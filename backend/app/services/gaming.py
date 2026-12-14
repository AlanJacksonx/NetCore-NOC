from __future__ import annotations

import asyncio
import ipaddress
import os
import socket
import struct
import time
from typing import Optional

from app.services.network_utils import ping_once

STUN_MAGIC_COOKIE = 0x2112A442
STUN_SERVERS: list[tuple[str, str, int]] = [
    ("Google STUN", "stun.l.google.com", 19302),
    ("Cloudflare STUN", "stun.cloudflare.com", 3478),
    ("Google STUN Alt", "stun1.l.google.com", 19302),
]

GAMING_CLOUD_PRESETS: list[dict] = [
    # FPS / Competitivo
    {"name": "Valve / CS2 (São Paulo)", "host": "gru.valve.net", "category": "FPS / Competitivo", "fallback_host": "steamcommunity.com"},
    {"name": "Riot / Valorant / LoL", "host": "riotgames.com", "category": "FPS / Competitivo"},
    {"name": "Fortnite (AWS São Paulo)", "host": "dynamodb.sa-east-1.amazonaws.com", "category": "FPS / Competitivo"},
    {"name": "Apex Legends / EA", "host": "ea.com", "category": "FPS / Competitivo"},
    # Consoles & Plataformas
    {"name": "PlayStation Network", "host": "playstation.com", "category": "Consoles & Plataformas"},
    {"name": "Xbox Live", "host": "xbox.com", "category": "Consoles & Plataformas"},
    {"name": "Steam Store / Relay", "host": "store.steampowered.com", "category": "Consoles & Plataformas"},
    {"name": "Discord Voice BR", "host": "discord.com", "category": "Consoles & Plataformas"},
    # Cloud BR
    {"name": "AWS São Paulo (sa-east-1)", "host": "s3.sa-east-1.amazonaws.com", "category": "Cloud BR"},
    {"name": "Google Cloud São Paulo", "host": "southamerica-east1-gcp.api.snapcraft.io", "category": "Cloud BR"},
    {"name": "Microsoft Azure Brazil", "host": "azure.microsoft.com", "category": "Cloud BR"},
    {"name": "Cloudflare Edge (Anycast)", "host": "1.1.1.1", "category": "Cloud BR"},
]


def _parse_stun_response(data: bytes, tx_id: bytes) -> Optional[tuple[str, int]]:
    if len(data) < 20:
        return None
    msg_type, msg_len, magic = struct.unpack("!HHI", data[:8])
    if msg_type != 0x0101 or magic != STUN_MAGIC_COOKIE:
        return None
    if data[8:20] != tx_id:
        return None

    offset = 20
    end = min(len(data), 20 + msg_len)
    while offset + 4 <= end:
        attr_type, attr_len = struct.unpack("!HH", data[offset : offset + 4])
        val_start = offset + 4
        val_end = val_start + attr_len
        if val_end > len(data):
            break
        val = data[val_start:val_end]

        # XOR-MAPPED-ADDRESS (0x0020)
        if attr_type == 0x0020 and attr_len >= 8:
            family = val[1]
            if family == 0x01:  # IPv4
                xport = struct.unpack("!H", val[2:4])[0]
                port = xport ^ (STUN_MAGIC_COOKIE >> 16)
                xip = struct.unpack("!I", val[4:8])[0]
                ip_int = xip ^ STUN_MAGIC_COOKIE
                return str(ipaddress.IPv4Address(ip_int)), port

        # MAPPED-ADDRESS (0x0001)
        if attr_type == 0x0001 and attr_len >= 8:
            family = val[1]
            if family == 0x01:
                port = struct.unpack("!H", val[2:4])[0]
                ip_int = struct.unpack("!I", val[4:8])[0]
                return str(ipaddress.IPv4Address(ip_int)), port

        # Padding para múltiplo de 4 bytes
        offset = val_end + ((4 - (attr_len % 4)) % 4)
    return None


def _run_stun_udp_sync() -> dict:
    """
    Executa Binding Requests STUN RFC 5389 em múltiplos servidores usando a mesma porta UDP local
    para detectar NAT Aberto, Moderado (Cone), Estrito (Simétrico) e CGNAT.
    """
    local_ip = "0.0.0.0"
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as tmp:
            tmp.connect(("1.1.1.1", 80))
            local_ip = tmp.getsockname()[0]
    except Exception:
        pass

    results: list[dict] = []
    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    sock.settimeout(2.5)
    try:
        sock.bind(("0.0.0.0", 0))
        local_port = sock.getsockname()[1]

        for name, host, port in STUN_SERVERS:
            if len(results) >= 2:
                break
            tx_id = os.urandom(12)
            req = struct.pack("!HHI", 0x0001, 0, STUN_MAGIC_COOKIE) + tx_id
            started = time.perf_counter()
            try:
                addr = socket.gethostbyname(host)
                sock.sendto(req, (addr, port))
                data, _ = sock.recvfrom(2048)
                rtt = round((time.perf_counter() - started) * 1000.0, 1)
                mapped = _parse_stun_response(data, tx_id)
                if mapped:
                    results.append(
                        {
                            "server": f"{name} ({host}:{port})",
                            "mapped_ip": mapped[0],
                            "mapped_port": mapped[1],
                            "rtt_ms": rtt,
                            "ok": True,
                        }
                    )
            except Exception as exc:
                results.append(
                    {
                        "server": f"{name} ({host}:{port})",
                        "mapped_ip": None,
                        "mapped_port": None,
                        "rtt_ms": None,
                        "ok": False,
                        "error": type(exc).__name__,
                    }
                )
    finally:
        sock.close()

    ok_res = [r for r in results if r.get("ok") and r.get("mapped_ip")]
    if not ok_res:
        return {
            "ok": False,
            "nat_type": "blocked",
            "nat_label": "UDP Bloqueado / Sem Resposta STUN",
            "local_ip": local_ip,
            "local_port": local_port,
            "mapped_ip": None,
            "mapped_port": None,
            "cgnat_suspected": False,
            "gaming_impact": "Não foi possível completar o teste STUN UDP. Verifique se o firewall bloqueia tráfego UDP de saída.",
            "probes": results,
        }

    first = ok_res[0]
    mapped_ip = first["mapped_ip"]
    mapped_port = first["mapped_port"]

    cgnat_net = ipaddress.IPv4Network("100.64.0.0/10")
    cgnat_suspected = False
    try:
        if ipaddress.IPv4Address(local_ip) in cgnat_net:
            cgnat_suspected = True
    except ValueError:
        pass

    if local_ip == mapped_ip:
        nat_type = "open"
        nat_label = "NAT Aberto (IP Público Direto)"
        impact = "Cenário ideal para jogos online, host de partidas P2P, chat de voz e matchmaking sem restrições."
    elif len(ok_res) >= 2:
        second = ok_res[1]
        if second["mapped_ip"] == mapped_ip and second["mapped_port"] == mapped_port:
            nat_type = "moderate"
            nat_label = "NAT Moderado (Cone NAT)"
            impact = (
                "Compatível com a grande maioria dos jogos competitivos, Discord, PSN e Xbox Live. "
                "A porta externa permanece consistente entre destinos (UPnP/Cone NAT)."
            )
        else:
            nat_type = "strict"
            nat_label = "NAT Estrito (Simétrico)"
            impact = (
                "O roteador ou CGNAT altera a porta externa para cada destino diferente. "
                "Pode causar dificuldade em partidas P2P, grupos/party de console e voz direta; ative UPnP ou solicite IPv4 público/IPv6 ao provedor."
            )
    else:
        nat_type = "moderate"
        nat_label = "NAT Moderado (1 servidor STUN)"
        impact = "Mapeamento UDP ativo e funcional para jogos online."

    if cgnat_suspected:
        impact = f"CGNAT detectado na faixa 100.64.0.0/10. {impact}"

    return {
        "ok": True,
        "nat_type": nat_type,
        "nat_label": nat_label,
        "local_ip": local_ip,
        "local_port": local_port,
        "mapped_ip": mapped_ip,
        "mapped_port": mapped_port,
        "cgnat_suspected": cgnat_suspected,
        "gaming_impact": impact,
        "probes": results,
    }


async def run_stun_nat_test() -> dict:
    return await asyncio.to_thread(_run_stun_udp_sync)


async def run_gaming_cloud_matrix() -> dict:
    started = time.perf_counter()
    sem = asyncio.Semaphore(16)

    async def probe_preset(item: dict) -> dict:
        async with sem:
            host_used = item["host"]
            samples: list[Optional[float]] = []

            for _ in range(4):
                ok, lat, _ = await ping_once(host_used, timeout_ms=900)
                samples.append(lat if ok else None)
                await asyncio.sleep(0.08)

            valid = [s for s in samples if s is not None]
            if not valid and item.get("fallback_host"):
                host_used = item["fallback_host"]
                samples = []
                for _ in range(3):
                    ok, lat, _ = await ping_once(host_used, timeout_ms=900)
                    samples.append(lat if ok else None)
                    await asyncio.sleep(0.08)
                valid = [s for s in samples if s is not None]

            total_sent = len(samples)
            received = len(valid)
            loss_pct = round(((total_sent - received) / total_sent) * 100.0, 1) if total_sent else 100.0
            avg_ms = round(sum(valid) / received, 1) if valid else None
            min_ms = round(min(valid), 1) if valid else None

            if len(valid) >= 2:
                diffs = [abs(valid[i] - valid[i - 1]) for i in range(1, len(valid))]
                jitter_ms = round(sum(diffs) / len(diffs), 1)
            elif len(valid) == 1:
                jitter_ms = 0.0
            else:
                jitter_ms = None

            lag_spikes = (
                sum(1 for v in valid if avg_ms is not None and v > (avg_ms + 20.0))
                if avg_ms is not None
                else 0
            )
            burst_loss = any(
                samples[i] is None and samples[i - 1] is None for i in range(1, len(samples))
            )

            if avg_ms is None:
                quality = "offline"
                quality_label = "Sem Resposta"
                gamer_grade = "D"
            elif avg_ms < 25.0 and (jitter_ms or 0) < 5.0 and loss_pct == 0 and lag_spikes == 0:
                quality = "competitive"
                quality_label = "Competitivo"
                gamer_grade = "S"
            elif avg_ms < 45.0 and loss_pct == 0 and not burst_loss:
                quality = "competitive"
                quality_label = "Competitivo"
                gamer_grade = "A"
            elif avg_ms <= 85.0 and loss_pct < 2.0:
                quality = "good"
                quality_label = "Bom"
                gamer_grade = "B"
            elif avg_ms <= 130.0:
                quality = "high"
                quality_label = "Alto"
                gamer_grade = "C"
            else:
                quality = "high"
                quality_label = "Alto"
                gamer_grade = "D"

            return {
                "name": item["name"],
                "host": host_used,
                "category": item["category"],
                "avg_ms": avg_ms,
                "min_ms": min_ms,
                "jitter_ms": jitter_ms,
                "loss_pct": loss_pct,
                "lag_spikes": lag_spikes,
                "burst_loss": burst_loss,
                "gamer_grade": gamer_grade,
                "quality": quality,
                "quality_label": quality_label,
                "ok": avg_ms is not None,
            }

    results = await asyncio.gather(*(probe_preset(p) for p in GAMING_CLOUD_PRESETS))
    results_sorted = sorted(
        results,
        key=lambda r: (0 if r["ok"] else 1, r["avg_ms"] if r["avg_ms"] is not None else 99999.0),
    )

    return {
        "duration_ms": round((time.perf_counter() - started) * 1000.0, 1),
        "total": len(results_sorted),
        "online": sum(1 for r in results_sorted if r["ok"]),
        "items": results_sorted,
    }
