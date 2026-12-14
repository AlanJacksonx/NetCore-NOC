from __future__ import annotations

import asyncio
import ipaddress
import re
import socket
import time
from typing import Optional

import httpx

from app.models import (
    LanDevice,
    LanInterfacesResponse,
    LanScanResponse,
    NetworkInterfaceInfo,
    PublicIpNatInfo,
    WolResponse,
)
from app.services.network_utils import (
    CREATE_NO_WINDOW,
    IS_WINDOWS,
    decode_windows_output,
    ping_once,
)
from app.services.oui_vendors import lookup_mac_vendor, normalize_mac

_IPV4_RE = re.compile(r"\b(\d{1,3}(?:\.\d{1,3}){3})\b")
_MAC_RE = re.compile(r"\b([0-9A-Fa-f]{2}(?:[:-][0-9A-Fa-f]{2}){5})\b")
_IPV6_RE = re.compile(r"\b([0-9a-fA-F]{1,4}:[0-9a-fA-F:]+(?:%\d+)?)\b")
_CGNAT_NET = ipaddress.IPv4Network("100.64.0.0/10")


def _parse_ipconfig_all(text: str) -> list[NetworkInterfaceInfo]:
    """Faz parse seguro da saída de `ipconfig /all` em PT-BR e EN-US."""
    interfaces: list[NetworkInterfaceInfo] = []
    current: Optional[NetworkInterfaceInfo] = None
    last_field: Optional[str] = None

    for raw_line in text.splitlines():
        line = raw_line.rstrip()
        if not line.strip():
            continue

        # Cabeçalho de adaptador (não começa com espaço e termina com ":")
        if not line.startswith(" ") and line.endswith(":"):
            if current:
                interfaces.append(current)
            name = line[:-1].strip()
            current = NetworkInterfaceInfo(name=name)
            last_field = None
            continue

        if current is None:
            continue

        stripped = line.strip()
        if ":" in stripped and (". :" in stripped or ".:" in stripped or stripped.split(":", 1)[0].count(".") >= 2):
            key_part, val_part = stripped.split(":", 1)
            key = key_part.replace(".", "").strip().lower()
            val = val_part.strip()
            last_field = key

            if "descri" in key:
                current.description = val or None
            elif "endere\u00e7o f\u00edsico" in key or "physical address" in key or "endereco fisico" in key:
                m = _MAC_RE.search(val)
                if m:
                    current.mac = normalize_mac(m.group(1))
            elif "dhcp habilitado" in key or "dhcp enabled" in key:
                current.dhcp_enabled = val.lower().startswith(("s", "y"))
            elif "ipv4" in key or "ip address" in key:
                m = _IPV4_RE.search(val)
                if m:
                    current.ipv4 = m.group(1)
                    current.active = True
            elif "m\u00e1scara" in key or "mascara" in key or "subnet mask" in key:
                m = _IPV4_RE.search(val)
                if m:
                    current.subnet_mask = m.group(1)
            elif "ipv6" in key:
                m = _IPV6_RE.search(val)
                if m:
                    ip6 = m.group(1).split("%")[0]
                    if ip6 not in current.ipv6:
                        current.ipv6.append(ip6)
            elif "gateway padr" in key or "default gateway" in key:
                m = _IPV4_RE.search(val)
                if m and m.group(1) != "0.0.0.0":
                    current.gateway = m.group(1)
            elif "servidores dns" in key or "dns servers" in key:
                m4 = _IPV4_RE.search(val)
                if m4 and m4.group(1) not in current.dns_servers:
                    current.dns_servers.append(m4.group(1))
                else:
                    m6 = _IPV6_RE.search(val)
                    if m6:
                        ip6 = m6.group(1).split("%")[0]
                        if ip6 not in current.dns_servers:
                            current.dns_servers.append(ip6)
        else:
            # Linhas de continuação (ex: Gateway IPv4 abaixo de IPv6 ou DNS secundário)
            if last_field:
                if "gateway padr" in last_field or "default gateway" in last_field:
                    m = _IPV4_RE.search(stripped)
                    if m and m.group(1) != "0.0.0.0" and not current.gateway:
                        current.gateway = m.group(1)
                elif "servidores dns" in last_field or "dns servers" in last_field:
                    m4 = _IPV4_RE.search(stripped)
                    if m4 and m4.group(1) not in current.dns_servers:
                        current.dns_servers.append(m4.group(1))
                    else:
                        m6 = _IPV6_RE.search(stripped)
                        if m6:
                            ip6 = m6.group(1).split("%")[0]
                            if ip6 not in current.dns_servers:
                                current.dns_servers.append(ip6)

    if current:
        interfaces.append(current)

    # Calcula CIDR para interfaces que têm IPv4 + Máscara
    for iface in interfaces:
        if iface.ipv4 and iface.subnet_mask:
            try:
                net = ipaddress.IPv4Network(f"{iface.ipv4}/{iface.subnet_mask}", strict=False)
                iface.cidr = str(net)
            except ValueError:
                pass

    # Ordena: ativas com gateway primeiro, depois ativas, depois inativas
    interfaces.sort(
        key=lambda i: (
            0 if (i.active and i.gateway) else 1 if i.active else 2,
            i.name.lower(),
        )
    )
    return interfaces


async def _fetch_public_ip(url: str) -> Optional[str]:
    try:
        async with httpx.AsyncClient(timeout=4.0) as client:
            resp = await client.get(url)
            if resp.status_code == 200:
                val = resp.text.strip()
                ipaddress.ip_address(val)
                return val
    except Exception:
        return None
    return None


async def detect_public_ip_and_nat(interfaces: list[NetworkInterfaceInfo]) -> PublicIpNatInfo:
    pub_v4_task = _fetch_public_ip("https://api.ipify.org")
    pub_v6_task = _fetch_public_ip("https://api6.ipify.org")
    pub_v4, pub_v6 = await asyncio.gather(pub_v4_task, pub_v6_task)

    primary = next((i for i in interfaces if i.active and i.gateway), None) or next(
        (i for i in interfaces if i.active and i.ipv4), None
    )
    local_v4 = primary.ipv4 if primary else None

    # Verifica se alguma interface ou gateway está em faixa CGNAT (100.64.0.0/10)
    cgnat_in_iface = False
    for iface in interfaces:
        for ip_cand in (iface.ipv4, iface.gateway):
            if ip_cand:
                try:
                    if ipaddress.IPv4Address(ip_cand) in _CGNAT_NET:
                        cgnat_in_iface = True
                except ValueError:
                    pass

    if cgnat_in_iface:
        return PublicIpNatInfo(
            public_ipv4=pub_v4,
            public_ipv6=pub_v6,
            dual_stack=bool(pub_v4 and pub_v6),
            local_ipv4=local_v4,
            nat_status="cgnat_detected",
            nat_explanation="Endereço na faixa RFC 6598 (100.64.0.0/10) detectado — conexão sob CGNAT do provedor.",
        )

    if local_v4 and pub_v4:
        if local_v4 == pub_v4:
            return PublicIpNatInfo(
                public_ipv4=pub_v4,
                public_ipv6=pub_v6,
                dual_stack=bool(pub_v4 and pub_v6),
                local_ipv4=local_v4,
                nat_status="public_direct",
                nat_explanation="IP público atribuído diretamente à interface local (sem NAT).",
            )
        return PublicIpNatInfo(
            public_ipv4=pub_v4,
            public_ipv6=pub_v6,
            dual_stack=bool(pub_v4 and pub_v6),
            local_ipv4=local_v4,
            nat_status="nat_standard",
            nat_explanation=(
                f"NAT padrão detectado (LAN {local_v4} -> WAN {pub_v4}). "
                "Para confirmar ausência de CGNAT no roteador, verifique se o IP WAN do roteador coincide com o IP público."
            ),
        )

    return PublicIpNatInfo(
        public_ipv4=pub_v4,
        public_ipv6=pub_v6,
        dual_stack=bool(pub_v4 and pub_v6),
        local_ipv4=local_v4,
        nat_status="unknown",
        nat_explanation="Não foi possível determinar o IP público externo no momento.",
    )


async def get_lan_interfaces() -> LanInterfacesResponse:
    interfaces: list[NetworkInterfaceInfo] = []
    if IS_WINDOWS:
        try:
            proc = await asyncio.create_subprocess_exec(
                "ipconfig",
                "/all",
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE,
                creationflags=CREATE_NO_WINDOW,
            )
            stdout, _ = await asyncio.wait_for(proc.communicate(), timeout=6.0)
            text = decode_windows_output(stdout)
            interfaces = _parse_ipconfig_all(text)
        except Exception:
            interfaces = []

    primary = next((i for i in interfaces if i.active and i.gateway and i.ipv4), None) or next(
        (i for i in interfaces if i.active and i.ipv4), None
    )
    default_cidr: Optional[str] = None
    if primary and primary.ipv4:
        try:
            net = ipaddress.IPv4Network(f"{primary.ipv4}/24", strict=False)
            default_cidr = str(net)
        except ValueError:
            default_cidr = primary.cidr

    public_info = await detect_public_ip_and_nat(interfaces)
    return LanInterfacesResponse(
        interfaces=interfaces,
        default_cidr=default_cidr,
        public_info=public_info,
    )


async def _read_arp_table() -> dict[str, str]:
    """Lê a tabela ARP local (`arp -a`) e retorna {ip: MAC_NORMALIZADO}."""
    arp_map: dict[str, str] = {}
    try:
        proc = await asyncio.create_subprocess_exec(
            "arp",
            "-a",
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
            creationflags=CREATE_NO_WINDOW,
        )
        stdout, _ = await asyncio.wait_for(proc.communicate(), timeout=5.0)
        text = decode_windows_output(stdout)
        for line in text.splitlines():
            ip_m = _IPV4_RE.search(line)
            mac_m = _MAC_RE.search(line)
            if ip_m and mac_m:
                ip_str = ip_m.group(1)
                mac_str = normalize_mac(mac_m.group(1))
                # Ignora broadcast/multicast
                if mac_str == "FF:FF:FF:FF:FF:FF" or mac_str.startswith(("01:00:5E", "33:33:")):
                    continue
                arp_map[ip_str] = mac_str
    except Exception:
        pass
    return arp_map


def _reverse_dns_sync(ip: str) -> Optional[str]:
    try:
        host, _, _ = socket.gethostbyaddr(ip)
        return host
    except Exception:
        return None


async def _resolve_hostname(ip: str) -> Optional[str]:
    try:
        return await asyncio.wait_for(asyncio.to_thread(_reverse_dns_sync, ip), timeout=0.9)
    except Exception:
        return None


async def scan_lan_subnet(cidr: Optional[str] = None) -> LanScanResponse:
    started = time.perf_counter()
    lan_info = await get_lan_interfaces()

    target_cidr = (cidr or "").strip() or lan_info.default_cidr
    if not target_cidr:
        return LanScanResponse(
            cidr="",
            scanned_hosts=0,
            found_count=0,
            duration_ms=0.0,
            error="Não foi possível detectar automaticamente a sub-rede local. Informe um CIDR (ex: 192.168.1.0/24).",
        )

    try:
        network = ipaddress.IPv4Network(target_cidr, strict=False)
    except ValueError as exc:
        return LanScanResponse(
            cidr=target_cidr,
            scanned_hosts=0,
            found_count=0,
            duration_ms=0.0,
            error=f"CIDR inválido: {exc}",
        )

    # Limita scan a no máximo /24 (254 hosts) para manter agilidade e não sobrecarregar
    hosts = [str(ip) for ip in network.hosts()]
    if len(hosts) > 254:
        hosts = hosts[:254]

    local_ips = {i.ipv4 for i in lan_info.interfaces if i.ipv4}
    local_macs = {i.ipv4: i.mac for i in lan_info.interfaces if i.ipv4 and i.mac}
    gateways = {i.gateway for i in lan_info.interfaces if i.gateway}

    semaphore = asyncio.Semaphore(48)
    ping_results: dict[str, Optional[float]] = {}

    async def probe(ip_str: str) -> None:
        async with semaphore:
            ok, latency, _ = await ping_once(ip_str, timeout_ms=350)
            if ok:
                ping_results[ip_str] = latency

    await asyncio.gather(*(probe(ip) for ip in hosts), return_exceptions=True)

    # Lê tabela ARP atualizada logo após o ping sweep
    arp_table = await _read_arp_table()

    # Combina IPs descobertos por ping + ARP dentro da sub-rede
    discovered_ips: set[str] = set(ping_results.keys())
    for arp_ip in arp_table.keys():
        try:
            if ipaddress.IPv4Address(arp_ip) in network and not arp_ip.endswith(".255"):
                discovered_ips.add(arp_ip)
        except ValueError:
            continue
    for lip in local_ips:
        try:
            if ipaddress.IPv4Address(lip) in network:
                discovered_ips.add(lip)
        except ValueError:
            continue

    sorted_ips = sorted(discovered_ips, key=lambda ip: tuple(int(p) for p in ip.split(".")))

    # Resolve hostnames locais em paralelo
    host_sem = asyncio.Semaphore(24)

    async def resolve_one(ip_str: str) -> tuple[str, Optional[str]]:
        async with host_sem:
            return ip_str, await _resolve_hostname(ip_str)

    hostname_pairs = await asyncio.gather(*(resolve_one(ip) for ip in sorted_ips))
    hostnames = dict(hostname_pairs)

    devices: list[LanDevice] = []
    for ip_str in sorted_ips:
        mac = arp_table.get(ip_str) or local_macs.get(ip_str)
        in_ping = ip_str in ping_results
        in_arp = ip_str in arp_table
        source = "ping+arp" if (in_ping and in_arp) else "arp" if in_arp else "ping"
        devices.append(
            LanDevice(
                ip=ip_str,
                mac=mac,
                vendor=lookup_mac_vendor(mac),
                hostname=hostnames.get(ip_str),
                latency_ms=ping_results.get(ip_str),
                is_gateway=ip_str in gateways,
                is_local=ip_str in local_ips,
                source=source,  # type: ignore[arg-type]
            )
        )

    duration_ms = round((time.perf_counter() - started) * 1000.0, 2)
    return LanScanResponse(
        cidr=str(network),
        scanned_hosts=len(hosts),
        found_count=len(devices),
        duration_ms=duration_ms,
        devices=devices,
    )


def send_wol_packet(mac: str, broadcast: str = "255.255.255.255", port: int = 9) -> WolResponse:
    """Envia um Magic Packet UDP Wake-on-LAN para o endereço MAC informado."""
    cleaned = re.sub(r"[^0-9A-Fa-f]", "", mac or "")
    if len(cleaned) != 12:
        raise ValueError("Endereço MAC inválido. Use o formato AA:BB:CC:DD:EE:FF.")

    norm_mac = normalize_mac(cleaned)
    mac_bytes = bytes.fromhex(cleaned)
    magic_packet = b"\xff" * 6 + mac_bytes * 16

    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
        sock.sendto(magic_packet, (broadcast, port))

    return WolResponse(
        ok=True,
        mac=norm_mac,
        broadcast=broadcast,
        port=port,
        message=f"Magic Packet Wake-on-LAN enviado para {norm_mac} via {broadcast}:{port}.",
    )
