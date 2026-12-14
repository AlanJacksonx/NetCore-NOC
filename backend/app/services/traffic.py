from __future__ import annotations

import asyncio
import time
from datetime import datetime
from typing import Optional

import psutil
from fastapi import WebSocket

from app.services.anomaly import anomaly_engine
from app.services.network_utils import CREATE_NO_WINDOW, IS_WINDOWS, decode_windows_output

# Estado leve compartilhado para snapshot REST (Zero-Waste para barra inferior)
_last_snap_counters = psutil.net_io_counters()
_last_snap_time = time.perf_counter()


def list_traffic_interfaces() -> list[str]:
    """Retorna nomes de interfaces disponíveis para monitoramento de throughput."""
    pernic = psutil.net_io_counters(pernic=True)
    return ["ALL"] + sorted(pernic.keys())


def get_traffic_snapshot() -> dict:
    """Retorna taxa RX/TX instantânea leve para polling da barra de telemetria."""
    global _last_snap_counters, _last_snap_time
    curr = psutil.net_io_counters()
    now = time.perf_counter()
    dt = max(0.2, now - _last_snap_time)
    drx = max(0, curr.bytes_recv - _last_snap_counters.bytes_recv)
    dtx = max(0, curr.bytes_sent - _last_snap_counters.bytes_sent)
    _last_snap_counters = curr
    _last_snap_time = now
    return {
        "rx_mbps": round((drx * 8.0) / (dt * 1_000_000.0), 3),
        "tx_mbps": round((dtx * 8.0) / (dt * 1_000_000.0), 3),
        "rx_kbps": round((drx / 1024.0) / dt, 2),
        "tx_kbps": round((dtx / 1024.0) / dt, 2),
    }


def _split_host_port(addr: str) -> tuple[str, Optional[int]]:
    addr = addr.strip()
    if addr in ("*", "*:*", ""):
        return "*", None
    if addr.startswith("["):
        idx = addr.rfind("]:")
        if idx != -1:
            host = addr[1:idx]
            port_s = addr[idx + 2 :]
            return host, int(port_s) if port_s.isdigit() else None
        return addr.strip("[]"), None
    if ":" in addr:
        host, port_s = addr.rsplit(":", 1)
        return host, int(port_s) if port_s.isdigit() else None
    return addr, None


def _build_pid_map() -> dict[int, str]:
    pid_map: dict[int, str] = {}
    for proc in psutil.process_iter(["pid", "name"]):
        try:
            pid = proc.info.get("pid")
            name = proc.info.get("name")
            if pid is not None and name:
                pid_map[int(pid)] = str(name)
        except (psutil.NoSuchProcess, psutil.AccessDenied):
            continue
    return pid_map


async def get_active_connections(
    state_filter: Optional[str] = None,
    search: Optional[str] = None,
    limit: int = 250,
) -> dict:
    """Lista conexões TCP/UDP ativas usando `netstat -ano` + nomes de processo via `psutil`."""
    pid_map = await asyncio.to_thread(_build_pid_map)
    connections: list[dict] = []

    if IS_WINDOWS:
        proc = await asyncio.create_subprocess_exec(
            "netstat",
            "-ano",
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
            creationflags=CREATE_NO_WINDOW,
        )
        stdout, _ = await asyncio.wait_for(proc.communicate(), timeout=6.0)
        text = decode_windows_output(stdout)

        for raw_line in text.splitlines():
            parts = raw_line.split()
            if len(parts) < 4:
                continue
            proto = parts[0].upper()
            if proto not in ("TCP", "UDP"):
                continue

            if proto == "TCP" and len(parts) >= 5:
                local_raw, remote_raw, state_raw, pid_raw = parts[1], parts[2], parts[3], parts[4]
                state = state_raw.upper()
                state_map = {
                    "ESTABELECIDA": "ESTABLISHED",
                    "ESCUTANDO": "LISTENING",
                    "AGUARDANDO": "TIME_WAIT",
                }
                state = state_map.get(state, state)
            elif proto == "UDP" and len(parts) >= 4:
                local_raw, remote_raw, pid_raw = parts[1], parts[2], parts[3]
                state = "LISTENING"
            else:
                continue

            pid = int(pid_raw) if pid_raw.isdigit() else 0
            local_ip, local_port = _split_host_port(local_raw)
            remote_ip, remote_port = _split_host_port(remote_raw)
            process_name = pid_map.get(pid, "System" if pid == 4 else f"PID {pid}")

            connections.append(
                {
                    "proto": proto,
                    "local_ip": local_ip,
                    "local_port": local_port,
                    "remote_ip": remote_ip,
                    "remote_port": remote_port,
                    "state": state,
                    "pid": pid,
                    "process": process_name,
                }
            )
    else:
        for c in psutil.net_connections(kind="inet"):
            pid = c.pid or 0
            connections.append(
                {
                    "proto": "TCP" if c.type == 1 else "UDP",
                    "local_ip": c.laddr.ip if c.laddr else "*",
                    "local_port": c.laddr.port if c.laddr else None,
                    "remote_ip": c.raddr.ip if c.raddr else "*",
                    "remote_port": c.raddr.port if c.raddr else None,
                    "state": c.status or "NONE",
                    "pid": pid,
                    "process": pid_map.get(pid, f"PID {pid}"),
                }
            )

    summary = {
        "total": len(connections),
        "established": sum(1 for c in connections if c["state"] == "ESTABLISHED"),
        "listening": sum(1 for c in connections if c["state"] == "LISTENING"),
        "time_wait": sum(1 for c in connections if c["state"] == "TIME_WAIT"),
    }

    filtered = connections
    if state_filter and state_filter.upper() != "ALL":
        sf = state_filter.upper()
        filtered = [c for c in filtered if c["state"] == sf]

    if search and search.strip():
        q = search.strip().lower()
        filtered = [
            c
            for c in filtered
            if q in c["process"].lower()
            or q in c["local_ip"].lower()
            or q in c["remote_ip"].lower()
            or q in str(c["local_port"] or "")
            or q in str(c["remote_port"] or "")
            or q in str(c["pid"])
        ]

    order = {"ESTABLISHED": 0, "LISTENING": 1, "SYN_SENT": 2, "TIME_WAIT": 3}
    filtered.sort(key=lambda c: (order.get(c["state"], 9), c["process"].lower()))

    return {
        "summary": summary,
        "connections": filtered[:limit],
    }


def _read_counters_for_iface(interface: str):
    if not interface or interface.upper() == "ALL":
        return psutil.net_io_counters(), "ALL"
    pernic = psutil.net_io_counters(pernic=True)
    if interface in pernic:
        return pernic[interface], interface
    return psutil.net_io_counters(), "ALL"


async def run_traffic_websocket_session(websocket: WebSocket, interface: str = "ALL") -> None:
    """Envia telemetria de throughput em tempo real a cada 1s (Modo Zero-Waste: só roda com cliente conectado)."""
    prev, active_iface = _read_counters_for_iface(interface)
    prev_time = time.perf_counter()
    start_rx = prev.bytes_recv
    start_tx = prev.bytes_sent
    peak_rx_mbps = 0.0
    peak_tx_mbps = 0.0

    try:
        while True:
            await asyncio.sleep(1.0)
            curr, active_iface = _read_counters_for_iface(interface)
            now = time.perf_counter()
            dt = max(0.2, now - prev_time)

            delta_rx = max(0, curr.bytes_recv - prev.bytes_recv)
            delta_tx = max(0, curr.bytes_sent - prev.bytes_sent)
            delta_rx_pkt = max(0, curr.packets_recv - prev.packets_recv)
            delta_tx_pkt = max(0, curr.packets_sent - prev.packets_sent)

            rx_kbps = round((delta_rx / 1024.0) / dt, 2)
            tx_kbps = round((delta_tx / 1024.0) / dt, 2)
            rx_mbps = round((delta_rx * 8.0) / (dt * 1_000_000.0), 3)
            tx_mbps = round((delta_tx * 8.0) / (dt * 1_000_000.0), 3)

            if rx_mbps > peak_rx_mbps:
                peak_rx_mbps = rx_mbps
            if tx_mbps > peak_tx_mbps:
                peak_tx_mbps = tx_mbps

            session_rx_mb = round(max(0, curr.bytes_recv - start_rx) / (1024.0 * 1024.0), 2)
            session_tx_mb = round(max(0, curr.bytes_sent - start_tx) / (1024.0 * 1024.0), 2)

            prev = curr
            prev_time = now

            await anomaly_engine.observe_traffic(rx_mbps, tx_mbps)

            await websocket.send_json(
                {
                    "type": "traffic_update",
                    "interface": active_iface,
                    "timestamp": datetime.now().strftime("%H:%M:%S"),
                    "rx_kbps": rx_kbps,
                    "tx_kbps": tx_kbps,
                    "rx_mbps": rx_mbps,
                    "tx_mbps": tx_mbps,
                    "rx_pps": round(delta_rx_pkt / dt, 1),
                    "tx_pps": round(delta_tx_pkt / dt, 1),
                    "peak_rx_mbps": peak_rx_mbps,
                    "peak_tx_mbps": peak_tx_mbps,
                    "session_rx_mb": session_rx_mb,
                    "session_tx_mb": session_tx_mb,
                }
            )
    except Exception:
        return
