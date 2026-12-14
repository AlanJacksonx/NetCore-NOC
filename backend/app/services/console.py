from __future__ import annotations

import asyncio
import shlex
import time

from app.services.diagnostics import run_whois_geo
from app.services.network_utils import (
    CREATE_NO_WINDOW,
    IS_WINDOWS,
    decode_windows_output,
    sanitize_target,
)

FORBIDDEN_CHARS = (";", "&", "|", "`", "$", "(", ")", "<", ">", "\n", "\r", "^", "%")

HELP_TEXT = """NetCore NOC v3.0 — Console Interativo Whitelisted
Comandos disponíveis:
  ping <alvo>           Testa conectividade ICMP (4 pacotes)
  tracert <alvo>        Rastreia rota até o destino (máx. 15 saltos)
  nslookup <domínio>    Consulta DNS do domínio
  whois <ip|domínio>    Consulta ASN, organização e geolocalização IP
  ipconfig [/all]       Exibe configuração das interfaces locais
  arp [-a]              Exibe a tabela ARP local
  netstat [-ano]        Lista conexões TCP/UDP ativas
  route print           Exibe tabela de roteamento local
  clear                 Limpa o terminal
  help                  Exibe esta ajuda"""


async def execute_console_command(raw_command: str) -> dict:
    started = time.perf_counter()
    cmd_str = (raw_command or "").strip()
    if not cmd_str:
        return {"ok": True, "command": "", "output": "", "duration_ms": 0.0}

    if any(ch in cmd_str for ch in FORBIDDEN_CHARS):
        return {
            "ok": False,
            "command": cmd_str,
            "output": "Erro de segurança: caracteres de encadeamento/redirecionamento de shell não são permitidos.",
            "duration_ms": 0.0,
        }

    try:
        tokens = shlex.split(cmd_str)
    except ValueError as exc:
        return {"ok": False, "command": cmd_str, "output": f"Sintaxe inválida: {exc}", "duration_ms": 0.0}

    if not tokens:
        return {"ok": True, "command": "", "output": "", "duration_ms": 0.0}

    base = tokens[0].lower()
    args = tokens[1:]

    if base == "help":
        return {"ok": True, "command": cmd_str, "output": HELP_TEXT, "duration_ms": 0.0}

    if base == "clear":
        return {"ok": True, "command": cmd_str, "output": "__CLEAR__", "duration_ms": 0.0}

    if base == "whois":
        if not args:
            return {"ok": False, "command": cmd_str, "output": "Uso: whois <ip|domínio>", "duration_ms": 0.0}
        try:
            target = sanitize_target(args[0])
            res = await run_whois_geo(target)
            if res.error:
                out = f"WHOIS erro: {res.error}"
            else:
                out = "\n".join(
                    [
                        f"Alvo         : {res.target}",
                        f"IP Resolvido : {res.resolved_ip or '—'}",
                        f"ASN          : {res.asn or '—'} {f'({res.as_name})' if res.as_name else ''}",
                        f"Organização  : {res.org or '—'}",
                        f"Provedor/ISP : {res.isp or '—'}",
                        f"Localização  : {', '.join(p for p in [res.city, res.region, res.country] if p) or '—'}",
                        f"Fuso Horário : {res.timezone or '—'}",
                        f"Fonte        : {res.source or '—'}",
                    ]
                )
            return {
                "ok": not bool(res.error),
                "command": cmd_str,
                "output": out,
                "duration_ms": round((time.perf_counter() - started) * 1000.0, 1),
            }
        except ValueError as exc:
            return {"ok": False, "command": cmd_str, "output": str(exc), "duration_ms": 0.0}

    # Monta comando estritamente whitelisted (nunca shell=True)
    exec_args: list[str]
    timeout_sec = 15.0

    if base == "ping":
        if not args:
            return {"ok": False, "command": cmd_str, "output": "Uso: ping <ip|domínio>", "duration_ms": 0.0}
        try:
            target = sanitize_target(args[-1])
        except ValueError as exc:
            return {"ok": False, "command": cmd_str, "output": str(exc), "duration_ms": 0.0}
        exec_args = ["ping", "-n", "4", "-w", "1000", target] if IS_WINDOWS else ["ping", "-c", "4", target]

    elif base == "tracert":
        if not args:
            return {"ok": False, "command": cmd_str, "output": "Uso: tracert <ip|domínio>", "duration_ms": 0.0}
        try:
            target = sanitize_target(args[-1])
        except ValueError as exc:
            return {"ok": False, "command": cmd_str, "output": str(exc), "duration_ms": 0.0}
        exec_args = ["tracert", "-d", "-h", "15", "-w", "800", target] if IS_WINDOWS else ["traceroute", "-n", "-m", "15", target]
        timeout_sec = 30.0

    elif base == "nslookup":
        if not args:
            return {"ok": False, "command": cmd_str, "output": "Uso: nslookup <domínio> [servidor_dns]", "duration_ms": 0.0}
        try:
            target = sanitize_target(args[0])
            exec_args = ["nslookup", target]
            if len(args) >= 2:
                exec_args.append(sanitize_target(args[1]))
        except ValueError as exc:
            return {"ok": False, "command": cmd_str, "output": str(exc), "duration_ms": 0.0}

    elif base == "ipconfig":
        if args and args[0].lower() == "/all":
            exec_args = ["ipconfig", "/all"]
        else:
            exec_args = ["ipconfig"]

    elif base == "arp":
        exec_args = ["arp", "-a"]

    elif base == "netstat":
        allowed_flags = {"-a", "-n", "-o", "-an", "-ano", "-e", "-s", "-r"}
        flag = args[0].lower() if (args and args[0].lower() in allowed_flags) else "-ano"
        exec_args = ["netstat", flag]

    elif base == "route":
        exec_args = ["route", "print"]

    else:
        return {
            "ok": False,
            "command": cmd_str,
            "output": f"Comando não permitido: '{base}'. Digite 'help' para ver os comandos whitelisted.",
            "duration_ms": 0.0,
        }

    try:
        proc = await asyncio.create_subprocess_exec(
            *exec_args,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
            creationflags=CREATE_NO_WINDOW,
        )
        try:
            stdout, stderr = await asyncio.wait_for(proc.communicate(), timeout=timeout_sec)
        except asyncio.TimeoutError:
            try:
                proc.kill()
                await proc.communicate()
            except Exception:
                pass
            return {
                "ok": False,
                "command": cmd_str,
                "output": f"Comando excedeu o tempo limite ({timeout_sec:.0f}s).",
                "duration_ms": round((time.perf_counter() - started) * 1000.0, 1),
            }

        out_text = decode_windows_output(stdout).strip()
        err_text = decode_windows_output(stderr).strip()
        combined = "\n".join(p for p in [out_text, err_text] if p) or "(Sem saída)"
        # Limita saída gigante para manter terminal ágil
        if len(combined) > 18000:
            combined = combined[:18000] + "\n... [saída truncada]"

        return {
            "ok": proc.returncode == 0,
            "command": cmd_str,
            "output": combined,
            "duration_ms": round((time.perf_counter() - started) * 1000.0, 1),
        }
    except Exception as exc:
        return {
            "ok": False,
            "command": cmd_str,
            "output": f"Erro ao executar comando: {exc}",
            "duration_ms": round((time.perf_counter() - started) * 1000.0, 1),
        }
