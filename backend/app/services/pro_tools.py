from __future__ import annotations

import asyncio
import ipaddress
import time
from typing import Optional

import dns.asyncresolver
import httpx

from app.services.network_utils import is_ip_address, ping_once, sanitize_target

CLOUD_GAMES_PRESETS: list[dict] = [
    # Cloud BR / Latam
    {"name": "AWS São Paulo (sa-east-1)", "host": "dynamodb.sa-east-1.amazonaws.com", "category": "Cloud BR/Latam"},
    {"name": "Google Cloud São Paulo", "host": "southamerica-east1-gcp.api.snapcraft.io", "category": "Cloud BR/Latam"},
    {"name": "Cloudflare Edge (Anycast)", "host": "1.1.1.1", "category": "Cloud BR/Latam"},
    {"name": "Microsoft Azure Brazil", "host": "azure.microsoft.com", "category": "Cloud BR/Latam"},
    # Serviços & Games
    {"name": "Steam / Valve", "host": "steamcommunity.com", "category": "Serviços & Games"},
    {"name": "Riot Games", "host": "riotgames.com", "category": "Serviços & Games"},
    {"name": "Discord", "host": "discord.com", "category": "Serviços & Games"},
    {"name": "PlayStation / Xbox Live", "host": "xbox.com", "category": "Serviços & Games"},
    {"name": "GitHub", "host": "github.com", "category": "Serviços & Games"},
    {"name": "YouTube", "host": "youtube.com", "category": "Serviços & Games"},
]


async def run_cloud_games_matrix() -> dict:
    started = time.perf_counter()
    sem = asyncio.Semaphore(16)

    async def probe_preset(item: dict) -> dict:
        async with sem:
            samples: list[float] = []
            for _ in range(2):
                ok, lat, _ = await ping_once(item["host"], timeout_ms=1000)
                if ok and lat is not None:
                    samples.append(lat)
                await asyncio.sleep(0.08)

            avg_ms = round(sum(samples) / len(samples), 1) if samples else None
            min_ms = round(min(samples), 1) if samples else None
            if avg_ms is None:
                quality = "offline"
                quality_label = "Sem Resposta"
            elif avg_ms < 35.0:
                quality = "competitive"
                quality_label = "Competitivo"
            elif avg_ms <= 85.0:
                quality = "good"
                quality_label = "Bom"
            else:
                quality = "high"
                quality_label = "Alto"

            return {
                "name": item["name"],
                "host": item["host"],
                "category": item["category"],
                "avg_ms": avg_ms,
                "min_ms": min_ms,
                "quality": quality,
                "quality_label": quality_label,
                "ok": avg_ms is not None,
            }

    results = await asyncio.gather(*(probe_preset(p) for p in CLOUD_GAMES_PRESETS))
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


def _prefix16(ip_str: str) -> Optional[str]:
    try:
        ip = ipaddress.IPv4Address(ip_str)
        parts = str(ip).split(".")
        return f"{parts[0]}.{parts[1]}"
    except ValueError:
        return None


async def _query_doh_json(url: str, headers: dict[str, str]) -> tuple[list[str], Optional[float], Optional[str]]:
    started = time.perf_counter()
    try:
        async with httpx.AsyncClient(timeout=5.0, verify=False) as client:
            resp = await client.get(url, headers=headers)
            elapsed = round((time.perf_counter() - started) * 1000.0, 1)
            if resp.status_code != 200:
                return [], elapsed, f"HTTP {resp.status_code}"
            data = resp.json()
            answers = [
                a.get("data")
                for a in data.get("Answer", [])
                if a.get("type") == 1 and a.get("data")
            ]
            return sorted(set(answers)), elapsed, None
    except Exception as exc:
        return [], None, type(exc).__name__


async def run_dns_hijack_check(target: str) -> dict:
    clean = sanitize_target(target)
    if is_ip_address(clean):
        return {
            "target": clean,
            "is_ip": True,
            "status": "skipped",
            "verdict": "Alvo é um endereço IP — verificação de DNS Hijacking aplica-se apenas a domínios.",
            "local_ips": [clean],
            "cloudflare_doh_ips": [],
            "google_doh_ips": [],
        }

    # 1. DNS Local do Sistema
    local_ips: list[str] = []
    local_ms: Optional[float] = None
    local_err: Optional[str] = None
    t0 = time.perf_counter()
    try:
        resolver = dns.asyncresolver.Resolver()
        resolver.lifetime = 3.0
        ans = await resolver.resolve(clean, "A")
        local_ms = round((time.perf_counter() - t0) * 1000.0, 1)
        local_ips = sorted({r.to_text() for r in ans})
    except Exception as exc:
        local_err = type(exc).__name__

    # 2. DoH Cloudflare + Google em paralelo
    cf_task = _query_doh_json(
        f"https://cloudflare-dns.com/dns-query?name={clean}&type=A",
        {"accept": "application/dns-json"},
    )
    gg_task = _query_doh_json(
        f"https://dns.google/resolve?name={clean}&type=A",
        {"accept": "application/json"},
    )
    (cf_ips, cf_ms, cf_err), (gg_ips, gg_ms, gg_err) = await asyncio.gather(cf_task, gg_task)

    doh_union = set(cf_ips) | set(gg_ips)
    local_set = set(local_ips)

    # Verifica se algum IP local é privado/sinkhole (ex: 0.0.0.0, 127.0.0.1, 10.x, 192.168.x) enquanto DoH retorna IP público
    local_has_sinkhole = any(
        ip in ("0.0.0.0", "127.0.0.1") or ipaddress.IPv4Address(ip).is_private
        for ip in local_ips
        if _prefix16(ip) is not None
    )
    doh_has_public = any(
        not ipaddress.IPv4Address(ip).is_private
        for ip in doh_union
        if _prefix16(ip) is not None
    )

    exact_match = bool(local_set & doh_union)
    local_p16 = {p for ip in local_ips if (p := _prefix16(ip))}
    doh_p16 = {p for ip in doh_union if (p := _prefix16(ip))}
    subnet_match = bool(local_p16 & doh_p16)

    if not doh_union:
        status = "inconclusive"
        verdict = "Não foi possível consultar servidores DoH externos (Cloudflare/Google) para comparação."
    elif not local_ips and doh_union:
        status = "suspicious"
        verdict = "DNS local falhou ao resolver o domínio, mas DoH (Cloudflare/Google) resolveu normalmente — possível bloqueio DNS local."
    elif local_has_sinkhole and doh_has_public:
        status = "hijacked"
        verdict = "ALERTA: DNS local retornou IP privado/sinkhole (0.0.0.0 / 127.0.0.1 / LAN) enquanto DoH retornou IP público — forte indício de bloqueio ou DNS Hijacking."
    elif exact_match:
        status = "clean"
        verdict = "Integridade DNS confirmada: resolução local coincide exatamente com DoH (Cloudflare / Google)."
    elif subnet_match:
        status = "clean_cdn"
        verdict = "Integridade DNS íntegra (CDN/Anycast): IPs variam por balanceamento regional, mas pertencem ao mesmo bloco de rede (/16) que DoH."
    else:
        status = "suspicious"
        verdict = "Divergência detectada entre DNS local e DoH (Cloudflare/Google). Pode indicar CDN regional distinta, proxy transparente ou interceptação DNS."

    return {
        "target": clean,
        "is_ip": False,
        "status": status,
        "verdict": verdict,
        "local_ips": local_ips,
        "local_ms": local_ms,
        "local_error": local_err,
        "cloudflare_doh_ips": cf_ips,
        "cloudflare_doh_ms": cf_ms,
        "cloudflare_doh_error": cf_err,
        "google_doh_ips": gg_ips,
        "google_doh_ms": gg_ms,
        "google_doh_error": gg_err,
    }


# ---------------------------------------------------------------------------
# v5.0: Auditoria de Propagação DNS (6 Resolvedores) & Segurança de E-mail
# ---------------------------------------------------------------------------

GLOBAL_DNS_RESOLVERS: list[tuple[str, str]] = [
    ("Cloudflare", "1.1.1.1"),
    ("Google", "8.8.8.8"),
    ("Quad9", "9.9.9.9"),
    ("OpenDNS", "208.67.222.222"),
    ("AdGuard", "94.140.14.14"),
    ("Level3", "4.2.2.1"),
]


async def _query_resolver_a(domain: str, name: str, ip: str) -> dict:
    resolver = dns.asyncresolver.Resolver(configure=False)
    resolver.nameservers = [ip]
    resolver.lifetime = 3.0
    resolver.timeout = 2.0
    t0 = time.perf_counter()
    try:
        ans = await resolver.resolve(domain, "A")
        ms = round((time.perf_counter() - t0) * 1000.0, 1)
        ips = sorted({r.to_text() for r in ans})
        return {"name": name, "resolver_ip": ip, "ok": True, "latency_ms": ms, "ips": ips, "error": None}
    except Exception as exc:
        return {"name": name, "resolver_ip": ip, "ok": False, "latency_ms": None, "ips": [], "error": type(exc).__name__}


async def _safe_dns_records(domain: str, rtype: str) -> list[str]:
    resolver = dns.asyncresolver.Resolver()
    resolver.lifetime = 3.0
    try:
        ans = await resolver.resolve(domain, rtype)
        return [r.to_text().strip('"') for r in ans]
    except Exception:
        return []


async def run_dns_audit(target: str) -> dict:
    """
    Auditoria v5.0:
    1. Propagação DNS Global simultânea em 6 resolvedores públicos.
    2. Auditoria de Segurança de E-mail: MX, SPF (TXT) e DMARC (_dmarc.<domínio>).
    """
    clean = sanitize_target(target)
    if is_ip_address(clean):
        return {
            "target": clean,
            "is_ip": True,
            "propagated": False,
            "propagation_pct": 0.0,
            "propagation_summary": "Informe um nome de domínio (ex: google.com) para auditar propagação DNS e SPF/DMARC.",
            "resolvers": [],
            "email_security": None,
        }

    # 1. Propagação DNS em 6 resolvedores
    prop_task = asyncio.gather(
        *(_query_resolver_a(clean, name, ip) for name, ip in GLOBAL_DNS_RESOLVERS)
    )
    # 2. Registros de E-mail (MX, TXT/SPF, _dmarc)
    mx_task = _safe_dns_records(clean, "MX")
    txt_task = _safe_dns_records(clean, "TXT")
    dmarc_task = _safe_dns_records(f"_dmarc.{clean}", "TXT")

    resolvers, mx_records, txt_records, dmarc_records = await asyncio.gather(
        prop_task, mx_task, txt_task, dmarc_task
    )

    ok_resolvers = [r for r in resolvers if r["ok"] and r["ips"]]
    propagation_pct = round((len(ok_resolvers) / len(GLOBAL_DNS_RESOLVERS)) * 100.0, 1)

    unique_sets = {tuple(r["ips"]) for r in ok_resolvers}
    if len(ok_resolvers) == 0:
        propagated = False
        prop_summary = "Nenhum dos 6 resolvedores globais conseguiu resolver o registro A."
    elif len(unique_sets) == 1 and len(ok_resolvers) == len(GLOBAL_DNS_RESOLVERS):
        propagated = True
        prop_summary = "100% propagado e consistente em todos os 6 resolvedores globais."
    elif len(ok_resolvers) == len(GLOBAL_DNS_RESOLVERS):
        propagated = True
        prop_summary = "Resolvido em todos os 6 provedores com IPs distintos por CDN/Anycast regional."
    else:
        propagated = False
        prop_summary = f"Propagação parcial: {len(ok_resolvers)}/{len(GLOBAL_DNS_RESOLVERS)} resolvedores responderam."

    # Análise de E-mail (MX / SPF / DMARC)
    spf_record = next((t for t in txt_records if "v=spf1" in t.lower()), None)
    dmarc_record = next((t for t in dmarc_records if "v=dmarc1" in t.lower()), None)

    dmarc_policy: Optional[str] = None
    if dmarc_record:
        lower = dmarc_record.lower()
        if "p=reject" in lower:
            dmarc_policy = "reject"
        elif "p=quarantine" in lower:
            dmarc_policy = "quarantine"
        elif "p=none" in lower:
            dmarc_policy = "none"

    score = 0
    if mx_records:
        score += 20
    if spf_record:
        score += 40
    if dmarc_record:
        score += 40 if dmarc_policy in ("reject", "quarantine") else 25

    if spf_record and dmarc_record and dmarc_policy in ("reject", "quarantine"):
        email_status = "protected"
        email_verdict = f"Protegido contra spoofing (SPF ativo + DMARC p={dmarc_policy})."
    elif spf_record or dmarc_record:
        email_status = "partial"
        email_verdict = (
            "Proteção parcial: recomenda-se manter SPF e DMARC com política 'quarantine' ou 'reject'."
        )
    else:
        email_status = "vulnerable"
        email_verdict = "Vulnerável a spoofing de e-mail: registros SPF e DMARC não encontrados."

    return {
        "target": clean,
        "is_ip": False,
        "propagated": propagated,
        "propagation_pct": propagation_pct,
        "propagation_summary": prop_summary,
        "resolvers": list(resolvers),
        "email_security": {
            "status": email_status,
            "score": score,
            "verdict": email_verdict,
            "mx_records": mx_records,
            "spf_present": bool(spf_record),
            "spf_record": spf_record,
            "dmarc_present": bool(dmarc_record),
            "dmarc_policy": dmarc_policy,
            "dmarc_record": dmarc_record,
        },
    }


# ---------------------------------------------------------------------------
# v6.0: Teste Dual-Stack (IPv4 vs IPv6 — Latência real por família de protocolo)
# ---------------------------------------------------------------------------

async def _probe_family_tcp(target: str, family: int) -> dict:
    import socket as _socket

    loop = asyncio.get_running_loop()
    try:
        infos = await loop.getaddrinfo(target, 443, family=family, type=_socket.SOCK_STREAM)
    except OSError:
        return {"supported": False, "ip": None, "latency_ms": None, "error": "Sem registro DNS / rota"}

    if not infos:
        return {"supported": False, "ip": None, "latency_ms": None, "error": "Sem endereço resolvido"}

    ip_addr = infos[0][4][0]
    samples: list[float] = []
    last_err: Optional[str] = None

    for _ in range(2):
        t0 = time.perf_counter()
        try:
            reader, writer = await asyncio.wait_for(
                asyncio.open_connection(ip_addr, 443),
                timeout=2.5,
            )
            ms = round((time.perf_counter() - t0) * 1000.0, 2)
            samples.append(ms)
            writer.close()
            try:
                await writer.wait_closed()
            except Exception:
                pass
        except Exception as exc:
            last_err = type(exc).__name__

    if not samples:
        return {"supported": False, "ip": ip_addr, "latency_ms": None, "error": last_err or "Falha de conexão"}

    return {
        "supported": True,
        "ip": ip_addr,
        "latency_ms": round(sum(samples) / len(samples), 2),
        "error": None,
    }


async def run_dual_stack_test(target: str) -> dict:
    """Compara conectividade e latência TCP real em IPv4 vs IPv6 para o mesmo destino."""
    import socket as _socket

    clean = sanitize_target(target)
    v4_res, v6_res = await asyncio.gather(
        _probe_family_tcp(clean, _socket.AF_INET),
        _probe_family_tcp(clean, _socket.AF_INET6),
    )

    if v4_res["supported"] and v6_res["supported"]:
        if v6_res["latency_ms"] < v4_res["latency_ms"]:
            diff = round(v4_res["latency_ms"] - v6_res["latency_ms"], 1)
            winner = "ipv6"
            summary = f"Dual-Stack ativo! IPv6 está {diff} ms mais rápido que IPv4."
        elif v4_res["latency_ms"] < v6_res["latency_ms"]:
            diff = round(v6_res["latency_ms"] - v4_res["latency_ms"], 1)
            winner = "ipv4"
            summary = f"Dual-Stack ativo! IPv4 está {diff} ms mais rápido que IPv6."
        else:
            winner = "tie"
            summary = "Dual-Stack ativo com latência idêntica entre IPv4 e IPv6."
    elif v4_res["supported"]:
        winner = "ipv4_only"
        summary = "Conectividade apenas via IPv4 (IPv6 indisponível na rede ou destino)."
    elif v6_res["supported"]:
        winner = "ipv6_only"
        summary = "Conectividade apenas via IPv6."
    else:
        winner = "none"
        summary = "Não foi possível conectar via IPv4 nem IPv6 na porta 443."

    return {
        "target": clean,
        "dual_stack": bool(v4_res["supported"] and v6_res["supported"]),
        "winner": winner,
        "summary": summary,
        "ipv4": v4_res,
        "ipv6": v6_res,
    }
