from __future__ import annotations

import asyncio
import re
import socket
import ssl
import time
from datetime import datetime, timezone
from typing import Optional

import dns.asyncresolver
import dns.exception
import dns.resolver
import dns.reversename
import httpx

from app.models import (
    DnsDiagnosticResult,
    DnsResolverBenchmark,
    FullDiagnosticReport,
    HttpSecurityResult,
    HttpSslResult,
    MtuProbeStep,
    PathMtuResult,
    PortScanItem,
    PortScanResult,
    QuickPingResult,
    RedirectHop,
    SecurityHeaderCheck,
    SslCertInfo,
    TracerouteHop,
    TracerouteResult,
    WhoisGeoResult,
)
from app.services.cache import whois_cache
from app.services.network_utils import (
    CREATE_NO_WINDOW,
    IS_WINDOWS,
    decode_windows_output,
    is_ip_address,
    is_private_ip,
    ping_once,
    resolve_ip,
    sanitize_target,
)

DNS_RESOLVERS: list[tuple[str, str]] = [
    ("Cloudflare", "1.1.1.1"),
    ("Google", "8.8.8.8"),
    ("Quad9", "9.9.9.9"),
    ("OpenDNS", "208.67.222.222"),
]

COMMON_SERVICES: dict[int, str] = {
    20: "FTP Data",
    21: "FTP",
    22: "SSH",
    23: "Telnet",
    25: "SMTP",
    53: "DNS",
    67: "DHCP",
    80: "HTTP",
    110: "POP3",
    123: "NTP",
    143: "IMAP",
    161: "SNMP",
    389: "LDAP",
    443: "HTTPS",
    445: "SMB",
    465: "SMTPS",
    587: "SMTP Submission",
    993: "IMAPS",
    995: "POP3S",
    1433: "MSSQL",
    1883: "MQTT",
    3306: "MySQL",
    3389: "RDP",
    5432: "PostgreSQL",
    5900: "VNC",
    6379: "Redis",
    8000: "HTTP Dev",
    8080: "HTTP Alt",
    8291: "MikroTik Winbox",
    8443: "HTTPS Alt",
    8728: "MikroTik API",
    8729: "MikroTik API-SSL",
    9000: "Sonar/App",
    27017: "MongoDB",
}

_HOP_LINE_RE = re.compile(r"^\s*(\d{1,2})\s+(.*)$")
_IPV4_RE = re.compile(r"\b(\d{1,3}(?:\.\d{1,3}){3})\b")
_IPV6_RE = re.compile(r"\b([0-9a-fA-F:]{3,}:[0-9a-fA-F:]+)\b")
_RTT_TOKEN_RE = re.compile(r"(?:<\s*1|\d+(?:[.,]\d+)?)\s*ms|\*", re.IGNORECASE)


# ---------------------------------------------------------------------------
# 0. Resumo rápido de Ping (Latência / Jitter / Perda)
# ---------------------------------------------------------------------------

async def run_quick_ping(target: str, count: int = 4) -> QuickPingResult:
    clean = sanitize_target(target)
    samples: list[Optional[float]] = []

    for i in range(count):
        ok, latency, _ = await ping_once(clean, timeout_ms=1000)
        samples.append(latency if ok else None)
        if i < count - 1:
            await asyncio.sleep(0.15)

    valid = [s for s in samples if s is not None]
    received = len(valid)
    loss_pct = round(((count - received) / count) * 100.0, 1)

    min_ms = round(min(valid), 2) if valid else None
    max_ms = round(max(valid), 2) if valid else None
    avg_ms = round(sum(valid) / received, 2) if valid else None

    if len(valid) >= 2:
        diffs = [abs(valid[i] - valid[i - 1]) for i in range(1, len(valid))]
        jitter_ms = round(sum(diffs) / len(diffs), 2)
    elif len(valid) == 1:
        jitter_ms = 0.0
    else:
        jitter_ms = None

    if received == 0:
        status = "offline"
    elif loss_pct > 0 or (avg_ms is not None and avg_ms >= 100.0):
        status = "degraded"
    else:
        status = "online"

    return QuickPingResult(
        target=clean,
        sent=count,
        received=received,
        packet_loss_pct=loss_pct,
        min_ms=min_ms,
        avg_ms=avg_ms,
        max_ms=max_ms,
        jitter_ms=jitter_ms,
        samples=samples,
        status=status,
    )


# ---------------------------------------------------------------------------
# 1. DNS Benchmark & Lookup
# ---------------------------------------------------------------------------

async def _query_record_type(domain: str, rtype: str) -> tuple[str, list[str]]:
    resolver = dns.asyncresolver.Resolver()
    resolver.lifetime = 3.0
    resolver.timeout = 2.0
    try:
        answer = await resolver.resolve(domain, rtype)
        values = [rdata.to_text().strip('"') for rdata in answer]
        return rtype, values
    except (dns.resolver.NoAnswer, dns.resolver.NXDOMAIN, dns.resolver.NoNameservers):
        return rtype, []
    except Exception:
        return rtype, []


async def _benchmark_resolver(domain: str, name: str, ip: str) -> DnsResolverBenchmark:
    resolver = dns.asyncresolver.Resolver(configure=False)
    resolver.nameservers = [ip]
    resolver.lifetime = 3.0
    resolver.timeout = 2.0

    started = time.perf_counter()
    try:
        answer = await resolver.resolve(domain, "A")
        elapsed_ms = round((time.perf_counter() - started) * 1000.0, 2)
        return DnsResolverBenchmark(
            name=name,
            ip=ip,
            latency_ms=elapsed_ms,
            answers=[r.to_text() for r in answer],
            ok=True,
        )
    except Exception as exc:
        return DnsResolverBenchmark(
            name=name,
            ip=ip,
            latency_ms=None,
            answers=[],
            ok=False,
            error=type(exc).__name__,
        )


async def run_dns_diagnostic(target: str) -> DnsDiagnosticResult:
    clean = sanitize_target(target)

    if is_ip_address(clean):
        reverse_ptr: Optional[str] = None
        try:
            rev_name = dns.reversename.from_address(clean)
            resolver = dns.asyncresolver.Resolver()
            resolver.lifetime = 3.0
            ans = await resolver.resolve(rev_name, "PTR")
            reverse_ptr = ans[0].to_text().rstrip(".")
        except Exception:
            reverse_ptr = None

        return DnsDiagnosticResult(
            target=clean,
            is_ip=True,
            reverse_ptr=reverse_ptr,
            records={"PTR": [reverse_ptr] if reverse_ptr else []},
            benchmarks=[],
            fastest_resolver=None,
        )

    record_types = ["A", "AAAA", "MX", "NS", "TXT", "CNAME"]

    records_task = asyncio.gather(*(_query_record_type(clean, rt) for rt in record_types))
    bench_task = asyncio.gather(
        *(_benchmark_resolver(clean, name, ip) for name, ip in DNS_RESOLVERS)
    )

    records_pairs, benchmarks = await asyncio.gather(records_task, bench_task)
    records = {rt: vals for rt, vals in records_pairs}

    ok_benchmarks = [b for b in benchmarks if b.ok and b.latency_ms is not None]
    fastest_name: Optional[str] = None
    if ok_benchmarks:
        best = min(ok_benchmarks, key=lambda b: b.latency_ms if b.latency_ms is not None else 1e9)
        best.fastest = True
        fastest_name = f"{best.name} ({best.ip})"

    return DnsDiagnosticResult(
        target=clean,
        is_ip=False,
        records=records,
        benchmarks=list(benchmarks),
        fastest_resolver=fastest_name,
    )


# ---------------------------------------------------------------------------
# 2. Scanner de Portas TCP Assíncrono
# ---------------------------------------------------------------------------

async def _scan_single_port(
    host: str,
    port: int,
    timeout: float,
    semaphore: asyncio.Semaphore,
) -> PortScanItem:
    service = COMMON_SERVICES.get(port, "Desconhecido")
    async with semaphore:
        started = time.perf_counter()
        try:
            reader, writer = await asyncio.wait_for(
                asyncio.open_connection(host, port),
                timeout=timeout,
            )
            elapsed_ms = round((time.perf_counter() - started) * 1000.0, 2)
            writer.close()
            try:
                await writer.wait_closed()
            except Exception:
                pass
            return PortScanItem(
                port=port,
                service=service,
                status="open",
                response_ms=elapsed_ms,
            )
        except ConnectionRefusedError:
            elapsed_ms = round((time.perf_counter() - started) * 1000.0, 2)
            return PortScanItem(
                port=port,
                service=service,
                status="closed",
                response_ms=elapsed_ms,
            )
        except (asyncio.TimeoutError, TimeoutError):
            return PortScanItem(
                port=port,
                service=service,
                status="timeout",
                response_ms=None,
            )
        except OSError:
            return PortScanItem(
                port=port,
                service=service,
                status="closed",
                response_ms=None,
            )


async def run_port_scan(
    target: str,
    ports: list[int],
    timeout: float = 1.5,
) -> PortScanResult:
    clean = sanitize_target(target)
    started = time.perf_counter()

    # Deduplica e valida faixa TCP
    valid_ports = sorted({int(p) for p in ports if 1 <= int(p) <= 65535})
    if not valid_ports:
        valid_ports = [80, 443]
    if len(valid_ports) > 256:
        valid_ports = valid_ports[:256]

    resolved = await resolve_ip(clean)
    scan_host = resolved or clean
    semaphore = asyncio.Semaphore(64)

    items = await asyncio.gather(
        *(_scan_single_port(scan_host, port, timeout, semaphore) for port in valid_ports)
    )
    duration_ms = round((time.perf_counter() - started) * 1000.0, 2)
    open_count = sum(1 for item in items if item.status == "open")

    return PortScanResult(
        target=clean,
        resolved_ip=resolved,
        open_count=open_count,
        total_scanned=len(items),
        duration_ms=duration_ms,
        ports=list(items),
    )


# ---------------------------------------------------------------------------
# 3. WHOIS / ASN / Geolocalização IP
# ---------------------------------------------------------------------------

async def run_whois_geo(target: str) -> WhoisGeoResult:
    clean = sanitize_target(target)
    resolved = await resolve_ip(clean)
    if not resolved:
        return WhoisGeoResult(
            target=clean,
            error="Não foi possível resolver o endereço IP do alvo.",
        )

    if is_private_ip(resolved):
        return WhoisGeoResult(
            target=clean,
            resolved_ip=resolved,
            is_private=True,
            org="Rede Local / IP Privado (RFC1918 ou Loopback)",
            isp="Local LAN",
            country="Rede Interna",
            source="Detecção Local",
        )

    cached_whois = whois_cache.get(resolved)
    if cached_whois is not None:
        return WhoisGeoResult(**{**cached_whois, "target": clean})

    # 1. Consulta principal via ip-api.com + enriquecimento BGP/RIR via RIPEstat (com cache TTL)
    try:
        url = (
            f"http://ip-api.com/json/{resolved}"
            "?fields=status,message,country,countryCode,regionName,city,lat,lon,timezone,isp,org,as,asname,query"
        )
        ripe_url = f"https://stat.ripe.net/data/network-info/data.json?resource={resolved}"
        rir_url = f"https://stat.ripe.net/data/rir/data.json?resource={resolved}"

        async with httpx.AsyncClient(timeout=5.0, verify=False) as client:
            resp_ip, resp_bgp, resp_rir = await asyncio.gather(
                client.get(url),
                client.get(ripe_url),
                client.get(rir_url),
                return_exceptions=True,
            )

        bgp_prefix: Optional[str] = None
        rir_name: Optional[str] = None
        if not isinstance(resp_bgp, Exception) and resp_bgp.status_code == 200:
            bgp_prefix = resp_bgp.json().get("data", {}).get("prefix")
        if not isinstance(resp_rir, Exception) and resp_rir.status_code == 200:
            rirs = resp_rir.json().get("data", {}).get("rirs") or []
            if rirs:
                rir_name = str(rirs[0].get("rir", "")).upper() or None

        if not isinstance(resp_ip, Exception) and resp_ip.status_code == 200:
            data = resp_ip.json()
            if data.get("status") == "success":
                as_raw = data.get("as") or ""
                asn_code = as_raw.split(" ")[0] if as_raw else None
                res_obj = WhoisGeoResult(
                    target=clean,
                    resolved_ip=data.get("query") or resolved,
                    is_private=False,
                    asn=asn_code,
                    as_name=data.get("asname") or as_raw or None,
                    org=data.get("org") or None,
                    isp=data.get("isp") or None,
                    bgp_prefix=bgp_prefix,
                    rir=rir_name,
                    country=data.get("country") or None,
                    country_code=data.get("countryCode") or None,
                    region=data.get("regionName") or None,
                    city=data.get("city") or None,
                    timezone=data.get("timezone") or None,
                    lat=data.get("lat"),
                    lon=data.get("lon"),
                    source="ip-api.com + RIPEstat BGP",
                )
                whois_cache.set(resolved, res_obj.model_dump())
                return res_obj
    except Exception:
        pass

    # 2. Fallback via RDAP oficial (ARIN/bootstrap)
    try:
        async with httpx.AsyncClient(timeout=6.0, follow_redirects=True) as client:
            resp = await client.get(f"https://rdap.arin.net/registry/ip/{resolved}")
            if resp.status_code == 200:
                data = resp.json()
                return WhoisGeoResult(
                    target=clean,
                    resolved_ip=resolved,
                    org=data.get("name") or data.get("handle"),
                    country=data.get("country"),
                    source="RDAP",
                )
    except Exception as exc:
        return WhoisGeoResult(
            target=clean,
            resolved_ip=resolved,
            error=f"Falha ao consultar geolocalização/WHOIS: {exc}",
        )

    return WhoisGeoResult(
        target=clean,
        resolved_ip=resolved,
        error="Sem dados retornados pelas APIs de geolocalização/WHOIS.",
    )


# ---------------------------------------------------------------------------
# 4. Traceroute Visual (Windows tracert -d -h 20 -w 1000)
# ---------------------------------------------------------------------------

def _parse_traceroute_output(text: str) -> list[TracerouteHop]:
    hops: list[TracerouteHop] = []

    for line in text.splitlines():
        match = _HOP_LINE_RE.match(line)
        if not match:
            continue
        hop_num = int(match.group(1))
        rest = match.group(2).strip()

        # Ignora linhas de cabeçalho que eventualmente comecem com número
        if not rest:
            continue

        # Extrai tokens de latência (até 3)
        raw_tokens = _RTT_TOKEN_RE.findall(rest)
        latencies: list[Optional[float]] = []
        for token in raw_tokens[:3]:
            t = token.strip().lower()
            if t == "*":
                latencies.append(None)
            elif "<" in t:
                latencies.append(0.5)
            else:
                num_match = re.search(r"\d+(?:[.,]\d+)?", t)
                if num_match:
                    latencies.append(float(num_match.group(0).replace(",", ".")))
                else:
                    latencies.append(None)

        # Extrai IP do salto
        ip: Optional[str] = None
        ipv4_matches = _IPV4_RE.findall(rest)
        if ipv4_matches:
            ip = ipv4_matches[-1]
        else:
            ipv6_matches = _IPV6_RE.findall(rest)
            if ipv6_matches:
                ip = ipv6_matches[-1]

        valid_lats = [v for v in latencies if v is not None]
        timed_out = len(valid_lats) == 0 and ip is None
        avg_ms = round(sum(valid_lats) / len(valid_lats), 2) if valid_lats else None
        max_ms = round(max(valid_lats), 2) if valid_lats else None

        hops.append(
            TracerouteHop(
                hop=hop_num,
                ip=ip,
                latencies_ms=latencies,
                avg_ms=avg_ms,
                max_ms=max_ms,
                timed_out=timed_out,
                raw=line.strip(),
            )
        )

    # Marca o salto com maior latência média como gargalo
    valid_hops = [h for h in hops if h.avg_ms is not None]
    if valid_hops:
        worst = max(valid_hops, key=lambda h: h.avg_ms if h.avg_ms is not None else -1.0)
        if worst.avg_ms is not None and worst.avg_ms > 0:
            worst.is_bottleneck = True

    return hops


async def run_traceroute(
    target: str,
    max_hops: int = 20,
    timeout_ms: int = 1000,
) -> TracerouteResult:
    clean = sanitize_target(target)
    started = time.perf_counter()
    resolved = await resolve_ip(clean)

    if IS_WINDOWS:
        cmd = ["tracert", "-d", "-h", str(max_hops), "-w", str(timeout_ms), clean]
    else:
        cmd = ["traceroute", "-n", "-m", str(max_hops), "-w", "1", clean]

    try:
        proc = await asyncio.create_subprocess_exec(
            *cmd,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
            creationflags=CREATE_NO_WINDOW,
        )
        try:
            stdout, stderr = await asyncio.wait_for(proc.communicate(), timeout=45.0)
        except asyncio.TimeoutError:
            try:
                proc.kill()
                await proc.communicate()
            except Exception:
                pass
            return TracerouteResult(
                target=clean,
                resolved_ip=resolved,
                completed=False,
                duration_ms=round((time.perf_counter() - started) * 1000.0, 2),
                error="Traceroute excedeu o tempo máximo (45s).",
            )

        output = decode_windows_output(stdout) + "\n" + decode_windows_output(stderr)
        hops = _parse_traceroute_output(output)
        bottleneck = next((h.hop for h in hops if h.is_bottleneck), None)
        duration_ms = round((time.perf_counter() - started) * 1000.0, 2)

        completed = bool(hops) and any(
            h.ip == resolved or h.ip == clean for h in hops if h.ip
        )

        return TracerouteResult(
            target=clean,
            resolved_ip=resolved,
            completed=completed,
            total_hops=len(hops),
            bottleneck_hop=bottleneck,
            duration_ms=duration_ms,
            hops=hops,
            error=None if hops else "Nenhum salto retornado pelo tracert.",
        )
    except Exception as exc:
        return TracerouteResult(
            target=clean,
            resolved_ip=resolved,
            completed=False,
            duration_ms=round((time.perf_counter() - started) * 1000.0, 2),
            error=str(exc),
        )


# ---------------------------------------------------------------------------
# 5. Check HTTP/HTTPS & SSL
# ---------------------------------------------------------------------------

def _extract_x509_name(name_tuple: tuple) -> str:
    parts: dict[str, str] = {}
    for rdn in name_tuple:
        for key, value in rdn:
            parts[key] = value
    cn = parts.get("commonName")
    org = parts.get("organizationName")
    if cn and org and cn != org:
        return f"{cn} ({org})"
    return cn or org or ", ".join(f"{k}={v}" for k, v in parts.items()) or "Desconhecido"


def _inspect_ssl_sync(hostname: str, port: int = 443, timeout: float = 5.0) -> SslCertInfo:
    ctx = ssl.create_default_context()
    try:
        with socket.create_connection((hostname, port), timeout=timeout) as sock:
            with ctx.wrap_socket(sock, server_hostname=hostname) as ssock:
                cert = ssock.getpeercert()
                protocol = ssock.version()
                if not cert:
                    return SslCertInfo(valid=True, protocol=protocol)

                issuer = _extract_x509_name(cert.get("issuer", ()))
                subject = _extract_x509_name(cert.get("subject", ()))
                not_before_raw = cert.get("notBefore")
                not_after_raw = cert.get("notAfter")

                not_before_iso: Optional[str] = None
                not_after_iso: Optional[str] = None
                days_remaining: Optional[int] = None

                if not_before_raw:
                    dt_b = datetime.strptime(not_before_raw, "%b %d %H:%M:%S %Y %Z").replace(
                        tzinfo=timezone.utc
                    )
                    not_before_iso = dt_b.isoformat()
                if not_after_raw:
                    dt_a = datetime.strptime(not_after_raw, "%b %d %H:%M:%S %Y %Z").replace(
                        tzinfo=timezone.utc
                    )
                    not_after_iso = dt_a.isoformat()
                    days_remaining = (dt_a - datetime.now(timezone.utc)).days

                return SslCertInfo(
                    valid=True,
                    issuer=issuer,
                    subject=subject,
                    not_before=not_before_iso,
                    not_after=not_after_iso,
                    days_remaining=days_remaining,
                    expiring_soon=bool(days_remaining is not None and days_remaining < 30),
                    protocol=protocol,
                )
    except ssl.SSLCertVerificationError as exc:
        return SslCertInfo(
            valid=False,
            error=f"Certificado inválido/não confiável: {exc.verify_message}",
        )
    except Exception as exc:
        return SslCertInfo(valid=False, error=str(exc))


async def run_http_ssl_check(target: str, timeout: float = 6.0) -> HttpSslResult:
    clean = sanitize_target(target)
    ssl_task = asyncio.to_thread(_inspect_ssl_sync, clean, 443, min(timeout, 5.0))

    http_result = HttpSslResult(target=clean)
    urls_to_try = [f"https://{clean}", f"http://{clean}"]

    last_error: Optional[str] = None
    async with httpx.AsyncClient(
        timeout=httpx.Timeout(timeout),
        follow_redirects=True,
        verify=False,
        headers={"User-Agent": "NetCore-NOC/1.0"},
    ) as client:
        for url in urls_to_try:
            started = time.perf_counter()
            try:
                async with client.stream("GET", url) as resp:
                    ttfb_ms = round((time.perf_counter() - started) * 1000.0, 2)
                    # Lê apenas um trecho pequeno para medir tempo total sem baixar arquivos grandes
                    chunk_budget = 0
                    async for chunk in resp.aiter_bytes():
                        chunk_budget += len(chunk)
                        if chunk_budget >= 65536:
                            break
                    total_ms = round((time.perf_counter() - started) * 1000.0, 2)

                    redirects = [
                        RedirectHop(status_code=h.status_code, url=str(h.url))
                        for h in resp.history
                    ]
                    http_result = HttpSslResult(
                        target=clean,
                        url_tested=url,
                        final_url=str(resp.url),
                        status_code=resp.status_code,
                        ok=200 <= resp.status_code < 400,
                        ttfb_ms=ttfb_ms,
                        total_ms=total_ms,
                        server=resp.headers.get("server"),
                        content_type=resp.headers.get("content-type"),
                        redirects=redirects,
                    )
                    last_error = None
                    break
            except Exception as exc:
                last_error = str(exc)

    ssl_info = await ssl_task
    http_result.ssl = ssl_info
    if last_error and http_result.status_code is None:
        http_result.error = f"Falha HTTP/HTTPS: {last_error}"

    return http_result


# ---------------------------------------------------------------------------
# 6. Path MTU Discovery (Teste de Fragmentação via busca binária)
# ---------------------------------------------------------------------------

_FRAGMENT_PATTERNS = (
    "precisa ser fragmentado",
    "needs to be fragmented",
    "df set",
    "df definido",
    "message too long",
    "frag needed",
)


async def _probe_mtu_payload(target: str, payload_size: int) -> tuple[bool, bool]:
    """
    Testa envio de pacote ICMP com bit Don't Fragment (DF) e payload específico.
    Retorna (sucesso, fragmentado).
    """
    if IS_WINDOWS:
        cmd = ["ping", "-n", "1", "-f", "-l", str(payload_size), "-w", "1000", target]
    else:
        cmd = ["ping", "-c", "1", "-M", "do", "-s", str(payload_size), "-W", "1", target]

    try:
        proc = await asyncio.create_subprocess_exec(
            *cmd,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
            creationflags=CREATE_NO_WINDOW,
        )
        stdout, stderr = await asyncio.wait_for(proc.communicate(), timeout=2.5)
        output = (decode_windows_output(stdout) + "\n" + decode_windows_output(stderr)).lower()

        if any(pat in output for pat in _FRAGMENT_PATTERNS):
            return False, True

        if proc.returncode == 0 and ("ms" in output or "ttl=" in output):
            return True, False
        return False, False
    except Exception:
        return False, False


async def run_path_mtu_discovery(target: str) -> PathMtuResult:
    """
    Descobre o Path MTU máximo sem fragmentação entre 1200 e 1500 bytes (payload 1172..1472 + 28 bytes IP+ICMP).
    """
    clean = sanitize_target(target)
    started = time.perf_counter()
    probes: list[MtuProbeStep] = []

    # Testa rapidamente o topo (1472 -> MTU 1500) primeiro para caminho feliz instantâneo
    ok_top, frag_top = await _probe_mtu_payload(clean, 1472)
    probes.append(MtuProbeStep(payload_bytes=1472, mtu_bytes=1500, ok=ok_top, fragmented=frag_top))

    if ok_top:
        duration_ms = round((time.perf_counter() - started) * 1000.0, 2)
        return PathMtuResult(
            target=clean,
            max_payload_bytes=1472,
            mtu_bytes=1500,
            classification="ethernet_1500",
            explanation="MTU 1500 bytes (Ethernet padrão) — rota livre de fragmentação.",
            probes=probes,
            duration_ms=duration_ms,
        )

    # Verifica piso mínimo (1172 -> MTU 1200)
    ok_low, frag_low = await _probe_mtu_payload(clean, 1172)
    probes.append(MtuProbeStep(payload_bytes=1172, mtu_bytes=1200, ok=ok_low, fragmented=frag_low))

    if not ok_low:
        duration_ms = round((time.perf_counter() - started) * 1000.0, 2)
        return PathMtuResult(
            target=clean,
            classification="failed",
            explanation="Alvo não respondeu a pacotes ICMP com DF=1 (possível bloqueio de ICMP ou rota inacessível).",
            probes=probes,
            duration_ms=duration_ms,
            error="Sem resposta ICMP para descoberta de MTU.",
        )

    low = 1172
    high = 1471
    best = 1172

    # Busca binária até convergência exata (no máximo ~9 passos)
    while low <= high:
        mid = (low + high) // 2
        ok, frag = await _probe_mtu_payload(clean, mid)
        probes.append(MtuProbeStep(payload_bytes=mid, mtu_bytes=mid + 28, ok=ok, fragmented=frag))
        if ok:
            best = mid
            low = mid + 1
        else:
            high = mid - 1

    mtu = best + 28
    if mtu >= 1500:
        classification = "ethernet_1500"
        explanation = "MTU 1500 bytes (Ethernet padrão) — sem sobrecarga de encapsulamento."
    elif 1488 <= mtu <= 1496:
        classification = "pppoe_1492"
        explanation = f"MTU {mtu} bytes (compatível com PPPoE 1492 bytes — sobrecarga de 8 bytes)."
    elif mtu >= 1360:
        classification = "vpn_tunnel"
        explanation = f"MTU {mtu} bytes — indica presença de túnel VPN, GRE, WireGuard ou encapsulamento MPLS."
    else:
        classification = "degraded"
        explanation = f"MTU reduzido ({mtu} bytes) — possível problema de MSS Clamping ou gargalo de fragmentação na rota."

    duration_ms = round((time.perf_counter() - started) * 1000.0, 2)
    return PathMtuResult(
        target=clean,
        max_payload_bytes=best,
        mtu_bytes=mtu,
        classification=classification,  # type: ignore[arg-type]
        explanation=explanation,
        probes=probes,
        duration_ms=duration_ms,
    )


# ---------------------------------------------------------------------------
# 7. Análise de Segurança HTTP & Cabeçalhos
# ---------------------------------------------------------------------------

async def run_http_security_check(target: str, timeout: float = 6.0) -> HttpSecurityResult:
    clean = sanitize_target(target)
    ssl_task = asyncio.to_thread(_inspect_ssl_sync, clean, 443, min(timeout, 5.0))

    raw_headers: dict[str, str] = {}
    url_tested: Optional[str] = None
    last_error: Optional[str] = None

    async with httpx.AsyncClient(
        timeout=httpx.Timeout(timeout),
        follow_redirects=True,
        verify=False,
        headers={"User-Agent": "NetCore-NOC/2.0"},
    ) as client:
        for url in (f"https://{clean}", f"http://{clean}"):
            try:
                resp = await client.get(url)
                url_tested = str(resp.url)
                raw_headers = {k.lower(): v for k, v in resp.headers.items()}
                last_error = None
                break
            except Exception as exc:
                last_error = str(exc)

    ssl_info = await ssl_task

    if last_error and not raw_headers:
        return HttpSecurityResult(
            target=clean,
            tls_version=ssl_info.protocol,
            ssl_days_remaining=ssl_info.days_remaining,
            ssl_expiring_soon=ssl_info.expiring_soon,
            ssl_valid=ssl_info.valid,
            error=f"Não foi possível coletar cabeçalhos HTTP: {last_error}",
        )

    specs = [
        (
            "Strict-Transport-Security (HSTS)",
            "strict-transport-security",
            25,
            "Ative HSTS para forçar HTTPS nos navegadores.",
        ),
        (
            "Content-Security-Policy (CSP)",
            "content-security-policy",
            25,
            "Configure CSP para mitigar XSS e injeção de scripts.",
        ),
        (
            "X-Frame-Options",
            "x-frame-options",
            15,
            "Adicione DENY ou SAMEORIGIN para prevenir Clickjacking.",
        ),
        (
            "X-Content-Type-Options",
            "x-content-type-options",
            15,
            "Defina como 'nosniff' para evitar MIME sniffing.",
        ),
        (
            "Referrer-Policy",
            "referrer-policy",
            10,
            "Configure Referrer-Policy (ex: strict-origin-when-cross-origin).",
        ),
    ]

    checks: list[SecurityHeaderCheck] = []
    score = 0
    for display_name, key, points, rec in specs:
        val = raw_headers.get(key)
        present = bool(val)
        if present:
            score += points
        checks.append(
            SecurityHeaderCheck(
                name=display_name,
                present=present,
                value=val,
                severity="ok" if present else "warning",
                recommendation="Configurado corretamente." if present else rec,
            )
        )

    # Bônus de 10 pontos por TLS válido e não expirando em breve
    if ssl_info.valid and not ssl_info.expiring_soon:
        score += 10

    server_hdr = raw_headers.get("server")
    checks.append(
        SecurityHeaderCheck(
            name="Server (Exposição de Banner)",
            present=bool(server_hdr),
            value=server_hdr or "Oculto",
            severity="info" if server_hdr else "ok",
            recommendation=(
                "Considere ocultar versão detalhada do servidor."
                if server_hdr
                else "Banner do servidor não exposto."
            ),
        )
    )

    if score >= 85:
        grade = "A"
    elif score >= 70:
        grade = "B"
    elif score >= 50:
        grade = "C"
    elif score >= 30:
        grade = "D"
    else:
        grade = "F"

    return HttpSecurityResult(
        target=clean,
        url_tested=url_tested,
        score=min(100, score),
        grade=grade,  # type: ignore[arg-type]
        server_header=server_hdr,
        tls_version=ssl_info.protocol,
        ssl_days_remaining=ssl_info.days_remaining,
        ssl_expiring_soon=ssl_info.expiring_soon,
        ssl_valid=ssl_info.valid,
        headers=checks,
    )


# ---------------------------------------------------------------------------
# Orquestração Completa em Paralelo
# ---------------------------------------------------------------------------

def evaluate_health(
    ping: Optional[QuickPingResult],
    http_ssl: Optional[HttpSslResult],
    ports: Optional[PortScanResult],
) -> tuple[str, str]:
    issues: list[str] = []
    severity = 0  # 0=healthy, 1=degraded, 2=critical

    if ping:
        if ping.status == "offline":
            severity = max(severity, 2)
            issues.append("100% de perda de pacotes ICMP")
        elif ping.status == "degraded":
            severity = max(severity, 1)
            issues.append(
                f"Latência média {ping.avg_ms}ms / perda {ping.packet_loss_pct}%"
            )

    if http_ssl and http_ssl.status_code is not None:
        if http_ssl.status_code >= 500:
            severity = max(severity, 2)
            issues.append(f"HTTP {http_ssl.status_code}")
        elif http_ssl.status_code >= 400:
            severity = max(severity, 1)
            issues.append(f"HTTP {http_ssl.status_code}")
        if http_ssl.ssl and not http_ssl.ssl.valid and http_ssl.url_tested and http_ssl.url_tested.startswith("https"):
            severity = max(severity, 1)
            issues.append("Alerta no certificado SSL")

    if severity == 2:
        status = "critical"
    elif severity == 1:
        status = "degraded"
    else:
        status = "healthy"

    if issues:
        summary = " • ".join(issues)
    else:
        parts: list[str] = []
        if ping and ping.avg_ms is not None:
            parts.append(f"Latência {ping.avg_ms}ms (perda {ping.packet_loss_pct}%)")
        if ports:
            parts.append(f"{ports.open_count} porta(s) aberta(s)")
        if http_ssl and http_ssl.status_code:
            parts.append(f"HTTP {http_ssl.status_code}")
        summary = " • ".join(parts) if parts else "Diagnóstico concluído sem anomalias"

    return status, summary


async def run_full_diagnostic(
    target: str,
    ports: list[int],
    port_timeout: float = 1.5,
) -> FullDiagnosticReport:
    clean = sanitize_target(target)

    ping_res, dns_res, port_res, whois_res, trace_res, http_res, mtu_res, sec_res = await asyncio.gather(
        run_quick_ping(clean),
        run_dns_diagnostic(clean),
        run_port_scan(clean, ports, port_timeout),
        run_whois_geo(clean),
        run_traceroute(clean),
        run_http_ssl_check(clean),
        run_path_mtu_discovery(clean),
        run_http_security_check(clean),
    )

    health_status, summary = evaluate_health(ping_res, http_res, port_res)

    return FullDiagnosticReport(
        target=clean,
        created_at=datetime.now(timezone.utc).astimezone().isoformat(),
        health_status=health_status,  # type: ignore[arg-type]
        summary=summary,
        ping=ping_res,
        dns=dns_res,
        ports=port_res,
        whois=whois_res,
        traceroute=trace_res,
        http_ssl=http_res,
        mtu=mtu_res,
        http_security=sec_res,
    )
