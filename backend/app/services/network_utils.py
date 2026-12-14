from __future__ import annotations

import asyncio
import ipaddress
import platform
import re
import socket
import subprocess
from typing import Optional
from urllib.parse import urlparse

IS_WINDOWS = platform.system().lower() == "windows"
CREATE_NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0) if IS_WINDOWS else 0

_HOSTNAME_RE = re.compile(
    r"^(?=.{1,253}$)(?!-)[A-Za-z0-9-]{1,63}(?<!-)(\.(?!-)[A-Za-z0-9-]{1,63}(?<!-))*\.?$"
)

# Compatível com Windows PT-BR (tempo=12ms / tempo<1ms) e EN-US (time=12ms / time<1ms)
_PING_LATENCY_RE = re.compile(
    r"(?:tempo|time)\s*([=<])\s*(\d+(?:[.,]\d+)?)\s*ms",
    re.IGNORECASE,
)

# Falhas comuns do ping Windows em PT-BR e EN-US
_PING_FAIL_PATTERNS = (
    "esgotado o tempo limite",
    "request timed out",
    "host de destino inacess",
    "destination host unreachable",
    "rede de destino inacess",
    "destination net unreachable",
    "falha geral",
    "general failure",
    "n\u00e3o p\u00f4de encontrar o host",
    "could not find host",
    "ping request could not find host",
    "transmit failed",
)


def decode_windows_output(raw: bytes) -> str:
    """Decodifica saída de comandos do Windows tratando CP850, CP1252 e UTF-8."""
    if not raw:
        return ""
    for encoding in ("utf-8", "cp850", "cp1252", "latin-1"):
        try:
            return raw.decode(encoding)
        except UnicodeDecodeError:
            continue
    return raw.decode("utf-8", errors="replace")


def sanitize_target(raw_target: str) -> str:
    """Normaliza e valida um alvo (IP ou domínio), evitando command injection."""
    target = (raw_target or "").strip()
    if not target:
        raise ValueError("O alvo não pode estar vazio.")

    if "://" in target:
        parsed = urlparse(target)
        target = parsed.hostname or ""
    else:
        # Remove caminho ou porta se o usuário colar algo como exemplo.com/path ou 1.1.1.1:80
        target = target.split("/")[0].strip()
        if target.count(":") == 1 and not target.startswith("["):
            host_part, port_part = target.split(":", 1)
            if port_part.isdigit():
                target = host_part
        target = target.strip("[]")

    if not target or len(target) > 253:
        raise ValueError("Alvo inválido. Informe um endereço IP ou domínio válido.")

    # Bloqueia caracteres perigosos
    if any(ch in target for ch in (" ", ";", "&", "|", "`", "$", "(", ")", "<", ">", "\n", "\r", "\\", "'", '"')):
        raise ValueError("O alvo contém caracteres não permitidos.")

    try:
        ipaddress.ip_address(target)
        return target
    except ValueError:
        pass

    if _HOSTNAME_RE.match(target):
        return target.rstrip(".")

    raise ValueError(f"Alvo inválido: '{raw_target}'. Informe um IP ou domínio válido.")


def is_ip_address(target: str) -> bool:
    try:
        ipaddress.ip_address(target)
        return True
    except ValueError:
        return False


def is_private_ip(ip_str: str) -> bool:
    try:
        ip_obj = ipaddress.ip_address(ip_str)
        return (
            ip_obj.is_private
            or ip_obj.is_loopback
            or ip_obj.is_link_local
            or ip_obj.is_reserved
            or ip_obj.is_multicast
        )
    except ValueError:
        return False


async def resolve_ip(target: str) -> Optional[str]:
    if is_ip_address(target):
        return target
    loop = asyncio.get_running_loop()
    try:
        infos = await loop.getaddrinfo(target, None, family=socket.AF_INET, type=socket.SOCK_STREAM)
        if infos:
            return infos[0][4][0]
    except OSError:
        pass
    try:
        infos = await loop.getaddrinfo(target, None, type=socket.SOCK_STREAM)
        if infos:
            return infos[0][4][0]
    except OSError:
        return None
    return None


async def ping_once(target: str, timeout_ms: int = 1000) -> tuple[bool, Optional[float], Optional[str]]:
    """
    Executa um único ping assíncrono sem exigir privilégios de Administrador.
    Retorna (sucesso, latencia_ms, erro).
    """
    clean_target = sanitize_target(target)
    if IS_WINDOWS:
        cmd = ["ping", "-n", "1", "-w", str(timeout_ms), clean_target]
    else:
        timeout_sec = max(1, int(round(timeout_ms / 1000)))
        cmd = ["ping", "-c", "1", "-W", str(timeout_sec), clean_target]

    try:
        proc = await asyncio.create_subprocess_exec(
            *cmd,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
            creationflags=CREATE_NO_WINDOW,
        )
        try:
            stdout, stderr = await asyncio.wait_for(
                proc.communicate(),
                timeout=(timeout_ms / 1000.0) + 2.5,
            )
        except asyncio.TimeoutError:
            try:
                proc.kill()
                await proc.communicate()
            except Exception:
                pass
            return False, None, "Tempo limite excedido"

        output = decode_windows_output(stdout) + "\n" + decode_windows_output(stderr)
        lowered = output.lower()

        match = _PING_LATENCY_RE.search(output)
        if match:
            operator = match.group(1)
            raw_val = match.group(2).replace(",", ".")
            val = float(raw_val)
            if operator == "<" and val <= 1.0:
                val = 0.5
            return True, round(val, 2), None

        for pattern in _PING_FAIL_PATTERNS:
            if pattern in lowered:
                if "encontrar o host" in lowered or "could not find host" in lowered:
                    return False, None, "Host não encontrado (DNS)"
                if "inacess" in lowered or "unreachable" in lowered:
                    return False, None, "Destino inacessível"
                if "esgotado" in lowered or "timed out" in lowered:
                    return False, None, "Tempo limite excedido"
                return False, None, "Falha na transmissão"

        if proc.returncode != 0:
            return False, None, "Sem resposta (timeout)"

        return False, None, "Não foi possível ler a latência"
    except Exception as exc:
        return False, None, str(exc)


async def detect_default_gateway() -> Optional[str]:
    """Detecta o IP do Gateway Padrão local no Windows sem privilégios elevados."""
    if IS_WINDOWS:
        # 1. Tenta ipconfig (funciona em PT-BR e EN-US)
        try:
            proc = await asyncio.create_subprocess_exec(
                "ipconfig",
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE,
                creationflags=CREATE_NO_WINDOW,
            )
            stdout, _ = await asyncio.wait_for(proc.communicate(), timeout=4.0)
            text = decode_windows_output(stdout)
            lines = text.splitlines()
            for idx, line in enumerate(lines):
                lower = line.lower()
                if "gateway padr" in lower or "default gateway" in lower:
                    # Verifica a mesma linha e a próxima (quando IPv6 vem antes de IPv4)
                    candidates = [line]
                    if idx + 1 < len(lines):
                        candidates.append(lines[idx + 1])
                    for candidate in candidates:
                        ipv4 = re.search(r"\b(\d{1,3}(?:\.\d{1,3}){3})\b", candidate)
                        if ipv4:
                            ip = ipv4.group(1)
                            if ip != "0.0.0.0":
                                try:
                                    ipaddress.IPv4Address(ip)
                                    return ip
                                except ValueError:
                                    continue
        except Exception:
            pass

        # 2. Fallback: route print 0.0.0.0
        try:
            proc = await asyncio.create_subprocess_exec(
                "route",
                "print",
                "0.0.0.0",
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE,
                creationflags=CREATE_NO_WINDOW,
            )
            stdout, _ = await asyncio.wait_for(proc.communicate(), timeout=4.0)
            text = decode_windows_output(stdout)
            for line in text.splitlines():
                parts = line.split()
                if len(parts) >= 3 and parts[0] == "0.0.0.0" and parts[1] == "0.0.0.0":
                    gw = parts[2]
                    try:
                        ipaddress.IPv4Address(gw)
                        return gw
                    except ValueError:
                        continue
        except Exception:
            pass

    return None
