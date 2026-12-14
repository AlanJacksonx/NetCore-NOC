from __future__ import annotations

import asyncio
import re
from collections import Counter, defaultdict
from datetime import datetime, timezone
from typing import Optional

from app.database import (
    create_security_event,
    list_security_events,
    list_trusted_devices,
)
from app.services.anomaly import anomaly_engine
from app.services.lan import _read_arp_table
from app.services.network_utils import (
    CREATE_NO_WINDOW,
    IS_WINDOWS,
    decode_windows_output,
    detect_default_gateway,
)
from app.services.oui_vendors import lookup_mac_vendor
from app.services.traffic import get_active_connections

HIGH_RISK_PORTS: dict[int, tuple[str, str]] = {
    21: ("FTP", "Protocolo sem criptografia — prefira SFTP/FTPS."),
    23: ("Telnet", "Tráfego em texto claro — desative imediatamente e use SSH."),
    135: ("MS-RPC", "Porta administrativa Windows — restrinja apenas à LAN confiável."),
    139: ("NetBIOS", "Compartilhamento legado — bloqueie na interface Pública."),
    445: ("SMB", "Alvo frequente de ransomware — garanta Firewall ativo e bloqueio WAN."),
    3306: ("MySQL", "Banco de dados exposto em 0.0.0.0 — faça bind em 127.0.0.1."),
    3389: ("RDP", "Área de Trabalho Remota — use VPN/NLA e nunca exponha na Internet."),
    5432: ("PostgreSQL", "Banco de dados exposto — restrinja em pg_hba.conf/Firewall."),
    5900: ("VNC", "Acesso remoto VNC — utilize túnel SSH/VPN."),
    8291: ("Winbox", "Gerência MikroTik — restrinja a IPs administrativos."),
}

# Estado em memória para detectar troca súbita do MAC do Gateway
_baseline_gateway_ip: Optional[str] = None
_baseline_gateway_mac: Optional[str] = None
_last_arp_threat_active: bool = False
_last_audit_score: int = 100
_last_rogue_count: int = 0


async def run_arp_watch() -> dict:
    """
    Detector Real de ARP Spoofing / MITM + Rogue Device Guard (sem Admin).
    1. Monitora troca súbita do MAC do Gateway Padrão.
    2. Detecta MAC duplicado mapeado para múltiplos IPs na mesma sub-rede.
    3. Cruza tabela ARP com `trusted_devices` para destacar dispositivos não autorizados.
    """
    global _baseline_gateway_ip, _baseline_gateway_mac, _last_arp_threat_active, _last_rogue_count

    gw_ip = await detect_default_gateway()
    arp_table = await _read_arp_table()
    trusted_rows = await list_trusted_devices()
    trusted_map = {r["mac"].upper(): r for r in trusted_rows}

    gw_mac = arp_table.get(gw_ip) if gw_ip else None
    alerts: list[dict] = []

    # 1. Verifica troca súbita do MAC do Gateway
    gateway_spoofed = False
    if gw_ip and gw_mac:
        if _baseline_gateway_ip is None or _baseline_gateway_ip != gw_ip:
            _baseline_gateway_ip = gw_ip
            _baseline_gateway_mac = gw_mac
        elif _baseline_gateway_mac and _baseline_gateway_mac != gw_mac:
            gateway_spoofed = True
            msg = (
                f"CRÍTICO: O MAC do Gateway Padrão ({gw_ip}) mudou subitamente de "
                f"{_baseline_gateway_mac} para {gw_mac}! Forte indício de ARP Spoofing / MITM."
            )
            evt = await create_security_event(
                category="arp_spoofing",
                severity="critical",
                title="Possível ARP Spoofing no Gateway Padrão!",
                description=msg,
                source_ip=gw_ip,
                source_mac=gw_mac,
            )
            alerts.append(evt)
            _baseline_gateway_mac = gw_mac

    # 2. Detecta MAC duplicado para múltiplos IPs
    mac_to_ips: dict[str, list[str]] = defaultdict(list)
    for ip, mac in arp_table.items():
        if ip.endswith(".255") or ip.startswith("224.") or ip.startswith("239."):
            continue
        mac_to_ips[mac.upper()].append(ip)

    duplicate_macs: list[dict] = []
    for mac, ips in mac_to_ips.items():
        if len(ips) >= 2:
            duplicate_macs.append({"mac": mac, "ips": sorted(ips), "vendor": lookup_mac_vendor(mac)})
            evt = await create_security_event(
                category="arp_duplicate_mac",
                severity="critical" if (gw_ip and gw_ip in ips) else "high",
                title=f"MAC Duplicado Detectado na LAN ({mac})",
                description=(
                    f"O mesmo endereço físico {mac} responde por múltiplos IPs ({', '.join(sorted(ips))}). "
                    "Pode indicar ataque ARP Poisoning/MITM ou interface proxy ARP."
                ),
                source_ip=ips[0],
                source_mac=mac,
            )
            alerts.append(evt)

    # 3. Rogue Device Guard: cruza com trusted_devices
    entries: list[dict] = []
    rogue_count = 0
    for ip, mac in sorted(arp_table.items(), key=lambda kv: tuple(int(p) for p in kv[0].split("."))):
        if ip.endswith(".255") or ip.startswith("224.") or ip.startswith("239."):
            continue
        mac_up = mac.upper()
        trusted_info = trusted_map.get(mac_up)
        is_trusted = trusted_info is not None
        if not is_trusted:
            rogue_count += 1
        entries.append(
            {
                "ip": ip,
                "mac": mac_up,
                "vendor": lookup_mac_vendor(mac_up),
                "is_gateway": ip == gw_ip,
                "trusted": is_trusted,
                "nickname": trusted_info["nickname"] if trusted_info else None,
            }
        )

    _last_arp_threat_active = gateway_spoofed or len(duplicate_macs) > 0
    _last_rogue_count = rogue_count

    return {
        "checked_at": datetime.now(timezone.utc).astimezone().isoformat(),
        "gateway_ip": gw_ip,
        "gateway_mac": gw_mac,
        "gateway_spoofed": gateway_spoofed,
        "duplicate_macs": duplicate_macs,
        "status": "critical" if _last_arp_threat_active else "warning" if rogue_count > 0 else "secure",
        "total_arp_hosts": len(entries),
        "trusted_count": len(entries) - rogue_count,
        "rogue_count": rogue_count,
        "alerts": alerts,
        "entries": entries,
    }


async def _check_windows_firewall() -> list[dict]:
    """Lê status dos perfis do Firewall do Windows (`netsh advfirewall show allprofiles`) sem Admin."""
    profiles: list[dict] = []
    if not IS_WINDOWS:
        return profiles
    try:
        proc = await asyncio.create_subprocess_exec(
            "netsh",
            "advfirewall",
            "show",
            "allprofiles",
            "state",
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
            creationflags=CREATE_NO_WINDOW,
        )
        stdout, _ = await asyncio.wait_for(proc.communicate(), timeout=5.0)
        text = decode_windows_output(stdout)

        current_name: Optional[str] = None
        for line in text.splitlines():
            s = line.strip()
            if not s:
                continue
            low = s.lower()
            if "dom" in low and ("perfil" in low or "profile" in low):
                current_name = "Domínio"
            elif "privad" in low or "private" in low:
                current_name = "Privado"
            elif "p\u00fablic" in low or "public" in low:
                current_name = "Público"
            elif (low.startswith("estado") or low.startswith("state")) and current_name:
                enabled = ("ativad" in low or " on" in low or low.endswith("on")) and "desativad" not in low
                profiles.append({"profile": current_name, "enabled": enabled})
                current_name = None
    except Exception:
        pass
    return profiles


async def run_soc_audit() -> dict:
    """
    Auditoria de Superfície Local & Firewall do Windows (somente-leitura, sem Admin):
    - Status dos 3 perfis do Firewall do Windows.
    - Portas de alto risco expostas em 0.0.0.0 / ::.
    - Detector de Flood / Port Scan ativo (SYN_SENT / conexões excessivas por IP remoto).
    - Nota de Postura de Segurança (0 a 100) + checklist de mitigação.
    """
    global _last_audit_score

    fw_task = _check_windows_firewall()
    conn_task = get_active_connections(state_filter="ALL", limit=500)
    firewall_profiles, conn_data = await asyncio.gather(fw_task, conn_task)

    all_conns = conn_data.get("connections", [])

    # 1. Portas expostas em 0.0.0.0 / ::
    exposed_high_risk: list[dict] = []
    seen_ports: set[int] = set()
    for c in all_conns:
        if c.get("state") == "LISTENING" and c.get("local_ip") in ("0.0.0.0", "::"):
            port = c.get("local_port")
            if port in HIGH_RISK_PORTS and port not in seen_ports:
                seen_ports.add(port)
                svc, advice = HIGH_RISK_PORTS[port]
                exposed_high_risk.append(
                    {
                        "port": port,
                        "service": svc,
                        "bind": c.get("local_ip"),
                        "process": c.get("process"),
                        "pid": c.get("pid"),
                        "advice": advice,
                    }
                )

    # 2. Detector de Flood / Port Scan ativo
    syn_count = sum(1 for c in all_conns if c.get("state") in ("SYN_SENT", "SYN_RECEIVED"))
    remote_counter: Counter[str] = Counter()
    for c in all_conns:
        rip = c.get("remote_ip") or ""
        if rip and rip not in ("*", "0.0.0.0", "::", "127.0.0.1", "::1"):
            remote_counter[rip] += 1

    suspicious_remote_ips = [
        {"ip": ip, "connections": cnt}
        for ip, cnt in remote_counter.most_common(10)
        if cnt >= 15
    ]
    flood_suspected = syn_count >= 12 or len(suspicious_remote_ips) > 0

    # 3. Nota de Postura de Segurança (0 a 100) + Checklist
    score = 100
    checklist: list[dict] = []

    disabled_fw = [p["profile"] for p in firewall_profiles if not p["enabled"]]
    if disabled_fw:
        score -= 25 * min(2, len(disabled_fw))
        checklist.append(
            {
                "severity": "critical",
                "title": f"Firewall do Windows desativado ({', '.join(disabled_fw)})",
                "action": "Reative todos os perfis no Windows Defender Firewall imediatamente.",
            }
        )
    elif firewall_profiles:
        checklist.append(
            {
                "severity": "ok",
                "title": "Firewall do Windows ativo em todos os perfis",
                "action": "Perfis Domínio, Privado e Público protegidos.",
            }
        )

    if exposed_high_risk:
        score -= min(35, len(exposed_high_risk) * 8)
        ports_list = ", ".join(f"{p['port']} ({p['service']})" for p in exposed_high_risk[:5])
        checklist.append(
            {
                "severity": "warning",
                "title": f"{len(exposed_high_risk)} porta(s) de alto risco em 0.0.0.0: {ports_list}",
                "action": "Restrinja o bind para 127.0.0.1 ou crie regras de bloqueio de entrada no Firewall.",
            }
        )
    else:
        checklist.append(
            {
                "severity": "ok",
                "title": "Nenhuma porta crítica (RDP/SMB/Telnet/DB) exposta em 0.0.0.0",
                "action": "Superfície de escuta local enxuta.",
            }
        )

    if flood_suspected:
        score -= 15
        checklist.append(
            {
                "severity": "warning",
                "title": f"Volume elevado de conexões simultâneas (SYN={syn_count}, Top IPs={len(suspicious_remote_ips)})",
                "action": "Inspecione os IPs remotos listados e use o Gerador de Bloqueio caso identifique abuso.",
            }
        )
    else:
        checklist.append(
            {
                "severity": "ok",
                "title": "Sem indícios de Port Scan ou Flood ativo",
                "action": f"Conexões SYN em nível normal ({syn_count}).",
            }
        )

    score = max(0, min(100, score))
    _last_audit_score = score

    return {
        "checked_at": datetime.now(timezone.utc).astimezone().isoformat(),
        "posture_score": score,
        "firewall_profiles": firewall_profiles,
        "exposed_high_risk_ports": exposed_high_risk,
        "syn_connections": syn_count,
        "suspicious_remote_ips": suspicious_remote_ips,
        "flood_suspected": flood_suspected,
        "checklist": checklist,
    }


async def get_soc_anomalies_and_defcon() -> dict:
    """Calcula o nível global DEFCON (5 Seguro -> 1 Crítico) combinando anomalias, ARP e postura."""
    recent_anomalies = anomaly_engine.get_recent_anomalies(max_age_seconds=900.0)
    recent_events = await list_security_events(limit=50)

    crit_count = sum(1 for e in recent_anomalies if e.get("severity") == "critical")
    high_count = sum(1 for e in recent_anomalies if e.get("severity") == "high")

    if _last_arp_threat_active or crit_count > 0:
        level = 1
        label = "DEFCON 1 — CRÍTICO"
        reason = "Ameaça crítica ativa detectada (ARP Spoofing/MITM ou evento crítico)."
    elif high_count >= 2 or _last_audit_score < 50:
        level = 2
        label = "DEFCON 2 — ALERTA MÁXIMO"
        reason = "Múltiplas anomalias de alta severidade ou postura de Firewall crítica."
    elif high_count == 1 or len(recent_anomalies) > 0 or _last_audit_score < 75:
        level = 3
        label = "DEFCON 3 — ELEVADO"
        reason = "Anomalia estatística Z-Score ativa ou portas de alto risco expostas."
    elif _last_rogue_count > 0:
        level = 4
        label = "DEFCON 4 — VIGILÂNCIA"
        reason = f"{_last_rogue_count} dispositivo(s) ainda não marcado(s) como confiável na LAN."
    else:
        level = 5
        label = "DEFCON 5 — SEGURO"
        reason = "Nenhuma anomalia estatística ou ameaça de rede detectada."

    return {
        "defcon": level,
        "defcon_label": label,
        "reason": reason,
        "posture_score": _last_audit_score,
        "arp_threat_active": _last_arp_threat_active,
        "rogue_devices_count": _last_rogue_count,
        "active_anomalies_count": len(recent_anomalies),
        "active_anomalies": recent_anomalies,
        "recent_events": recent_events,
    }
