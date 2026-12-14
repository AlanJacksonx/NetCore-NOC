from __future__ import annotations

import asyncio
import os
import time
from datetime import datetime
from typing import Optional

import httpx
from fastapi import WebSocket

from app.services.network_utils import ping_once

DOWNLOAD_ENDPOINTS = [
    ("Cloudflare Speed (25MB)", "https://speed.cloudflare.com/__down?bytes=25000000"),
    ("Cloudflare Speed (10MB)", "https://speed.cloudflare.com/__down?bytes=10000000"),
    ("OVH Proof (10MB)", "https://proof.ovh.net/files/10Mb.dat"),
    ("Hetzner Speed", "https://fsn1-speed.hetzner.com/100MB.bin"),
    ("GitHub Raw Fallback", "https://raw.githubusercontent.com/torvalds/linux/master/MAINTAINERS"),
]

UPLOAD_ENDPOINTS = [
    ("Cloudflare Speed", "https://speed.cloudflare.com/__up"),
    ("Postman Echo", "https://postman-echo.com/post"),
    ("HTTPBin Fallback", "https://httpbin.org/post"),
]


def _grade_bufferbloat(
    idle_ms: Optional[float],
    dl_ms: Optional[float],
    ul_ms: Optional[float],
) -> tuple[str, float, str]:
    if idle_ms is None:
        return (
            "C",
            0.0,
            "Não foi possível medir a latência ICMP em repouso; nota estimada como moderada.",
        )

    dl_delta = max(0.0, (dl_ms - idle_ms)) if dl_ms is not None else 0.0
    ul_delta = max(0.0, (ul_ms - idle_ms)) if ul_ms is not None else 0.0
    worst_delta = round(max(dl_delta, ul_delta), 2)

    if worst_delta < 5.0:
        return (
            "A+",
            worst_delta,
            "Excelente controle de fila (SQM/AQM ideal). Zero impacto em chamadas de voz, jogos competitivos e streaming 4K simultâneos.",
        )
    if worst_delta < 30.0:
        return (
            "A",
            worst_delta,
            "Latência sob carga muito baixa. Excelente para videochamadas, jogos online e uso intenso sem engasgos.",
        )
    if worst_delta < 60.0:
        return (
            "B",
            worst_delta,
            "Bufferbloat leve sob saturação. Chamadas e streaming funcionam bem; jogos competitivos podem notar pequenas oscilações durante uploads pesados.",
        )
    if worst_delta < 200.0:
        return (
            "C",
            worst_delta,
            "Bufferbloat moderado. Uploads ou downloads grandes podem causar travamentos breves em VoIP, videoconferências e picos de ping em jogos.",
        )
    if worst_delta < 400.0:
        return (
            "D",
            worst_delta,
            "Bufferbloat elevado. A fila do roteador está retendo pacotes em excesso; recomenda-se ativar QoS / SQM (CAKE ou fq_codel).",
        )
    return (
        "F",
        worst_delta,
        "Bufferbloat severo! Sob carga, a latência dispara acima de +400ms, comprometendo fortemente chamadas, jogos e navegação interativa.",
    )


async def _safe_send(ws: WebSocket, payload: dict) -> bool:
    try:
        await ws.send_json(payload)
        return True
    except Exception:
        return False


async def _emit_log(ws: WebSocket, level: str, text: str) -> bool:
    return await _safe_send(
        ws,
        {
            "type": "speedtest_log",
            "timestamp": datetime.now().strftime("%H:%M:%S"),
            "level": level,
            "text": text,
        },
    )


async def run_speedtest_websocket_session(websocket: WebSocket, ping_target: str = "1.1.1.1") -> None:
    stop_event = asyncio.Event()

    async def listen_stop() -> None:
        try:
            while not stop_event.is_set():
                msg = await websocket.receive_text()
                if "stop" in msg.lower():
                    stop_event.set()
                    break
        except Exception:
            stop_event.set()

    listener = asyncio.create_task(listen_stop())

    try:
        if not await _emit_log(websocket, "info", f"Conectado ao motor Speedtest v4.0 (alvo ICMP: {ping_target})."):
            return

        # ------------------------------------------------------------------
        # FASE 1: Latência em Repouso (Idle)
        # ------------------------------------------------------------------
        if not await _safe_send(
            websocket,
            {
                "type": "speedtest_phase",
                "phase": "idle",
                "message": f"Medindo latência em repouso (Idle) contra {ping_target}...",
            },
        ):
            return
        await _emit_log(websocket, "info", f"Fase 1/3: Coletando 5 amostras de ping em repouso ({ping_target})...")

        idle_samples: list[float] = []
        for i in range(5):
            if stop_event.is_set():
                return
            ok, lat, _ = await ping_once(ping_target, timeout_ms=900)
            if ok and lat is not None:
                idle_samples.append(lat)
            if not await _safe_send(
                websocket,
                {
                    "type": "speedtest_tick",
                    "phase": "idle",
                    "progress": round(((i + 1) / 5) * 15, 1),
                    "mbps": 0.0,
                    "latency_ms": lat if ok else None,
                },
            ):
                return
            await asyncio.sleep(0.15)

        idle_ms = round(sum(idle_samples) / len(idle_samples), 2) if idle_samples else None
        await _emit_log(
            websocket,
            "ok" if idle_ms is not None else "warn",
            f"Latência Idle média: {idle_ms} ms" if idle_ms is not None else "Sem resposta ICMP em repouso (prosseguindo com teste HTTP).",
        )

        # ------------------------------------------------------------------
        # FASE 2: Teste de Download + Ping Sob Carga
        # ------------------------------------------------------------------
        if not await _safe_send(
            websocket,
            {
                "type": "speedtest_phase",
                "phase": "download",
                "idle_ms": idle_ms,
                "message": "Medindo velocidade de Download e latência sob carga...",
            },
        ):
            return
        await _emit_log(websocket, "info", "Fase 2/3: Iniciando streaming de Download + pings paralelos...")

        dl_latencies: list[float] = []
        dl_done = asyncio.Event()

        async def ping_during_phase(bucket: list[float], done_evt: asyncio.Event) -> None:
            while not done_evt.is_set() and not stop_event.is_set():
                ok, lat, _ = await ping_once(ping_target, timeout_ms=900)
                if ok and lat is not None:
                    bucket.append(lat)
                await asyncio.sleep(0.35)

        dl_ping_task = asyncio.create_task(ping_during_phase(dl_latencies, dl_done))

        dl_bytes = 0
        dl_started = time.perf_counter()
        dl_mbps_final = 0.0
        dl_target_seconds = 5.5
        dl_server_used = "Cloudflare Speed"
        dl_warning: Optional[str] = None

        try:
            async with httpx.AsyncClient(
                timeout=httpx.Timeout(connect=4.0, read=8.0, write=8.0, pool=4.0),
                follow_redirects=True,
                verify=False,
                headers={"User-Agent": "NetCore-NOC/4.0"},
            ) as client:
                last_emit = dl_started
                while (time.perf_counter() - dl_started) < dl_target_seconds and not stop_event.is_set():
                    succeeded_once = False
                    for srv_name, url in DOWNLOAD_ENDPOINTS:
                        if stop_event.is_set() or (time.perf_counter() - dl_started) >= dl_target_seconds:
                            break
                        try:
                            async with client.stream("GET", url) as resp:
                                if resp.status_code != 200:
                                    await _emit_log(websocket, "warn", f"{srv_name} retornou HTTP {resp.status_code}, tentando fallback...")
                                    continue
                                if dl_bytes == 0:
                                    await _emit_log(websocket, "ok", f"Conectado ao servidor de Download: {srv_name}")
                                dl_server_used = srv_name
                                succeeded_once = True
                                async for chunk in resp.aiter_bytes(chunk_size=65536):
                                    if stop_event.is_set():
                                        break
                                    dl_bytes += len(chunk)
                                    now = time.perf_counter()
                                    elapsed = max(0.05, now - dl_started)
                                    dl_mbps_final = round((dl_bytes * 8.0) / (elapsed * 1_000_000.0), 2)
                                    if (now - last_emit) >= 0.22:
                                        last_emit = now
                                        pct = min(55.0, 15.0 + (elapsed / dl_target_seconds) * 40.0)
                                        if not await _safe_send(
                                            websocket,
                                            {
                                                "type": "speedtest_tick",
                                                "phase": "download",
                                                "progress": round(pct, 1),
                                                "mbps": dl_mbps_final,
                                                "latency_ms": dl_latencies[-1] if dl_latencies else idle_ms,
                                            },
                                        ):
                                            stop_event.set()
                                            break
                                    if elapsed >= dl_target_seconds:
                                        break
                            if succeeded_once:
                                break
                        except Exception as exc:
                            await _emit_log(websocket, "warn", f"Falha em {srv_name}: {type(exc).__name__} — tentando próximo servidor...")
                            continue
                    if not succeeded_once:
                        dl_warning = "Todos os servidores externos de download falharam ou foram bloqueados."
                        await _emit_log(websocket, "error", dl_warning)
                        break
        finally:
            dl_done.set()
            await dl_ping_task

        dl_elapsed = max(0.05, time.perf_counter() - dl_started)
        if dl_bytes > 0:
            dl_mbps_final = round((dl_bytes * 8.0) / (dl_elapsed * 1_000_000.0), 2)
        dl_loaded_ms = (
            round(sum(dl_latencies) / len(dl_latencies), 2) if dl_latencies else idle_ms
        )
        await _emit_log(
            websocket,
            "ok",
            f"Download concluído: {dl_mbps_final:.2f} Mbps (latência sob carga: {dl_loaded_ms if dl_loaded_ms is not None else '—'} ms).",
        )

        if stop_event.is_set():
            return

        # ------------------------------------------------------------------
        # FASE 3: Teste de Upload + Ping Sob Carga
        # ------------------------------------------------------------------
        if not await _safe_send(
            websocket,
            {
                "type": "speedtest_phase",
                "phase": "upload",
                "download_mbps": dl_mbps_final,
                "download_latency_ms": dl_loaded_ms,
                "message": "Medindo velocidade de Upload e latência sob carga...",
            },
        ):
            return
        await _emit_log(websocket, "info", "Fase 3/3: Iniciando envio de Upload + pings paralelos...")

        ul_latencies: list[float] = []
        ul_done = asyncio.Event()
        ul_ping_task = asyncio.create_task(ping_during_phase(ul_latencies, ul_done))

        ul_bytes = 0
        ul_started = time.perf_counter()
        ul_mbps_final = 0.0
        ul_target_seconds = 5.0
        payload_chunk = os.urandom(1536 * 1024)  # 1.5 MB por POST

        try:
            async with httpx.AsyncClient(
                timeout=httpx.Timeout(connect=4.0, read=8.0, write=8.0, pool=4.0),
                verify=False,
                headers={"User-Agent": "NetCore-NOC/4.0", "Content-Type": "application/octet-stream"},
            ) as client:
                logged_ul_srv = False
                while (time.perf_counter() - ul_started) < ul_target_seconds and not stop_event.is_set():
                    sent_this_round = False
                    for srv_name, url in UPLOAD_ENDPOINTS:
                        if stop_event.is_set():
                            break
                        try:
                            resp = await client.post(url, content=payload_chunk)
                            if resp.status_code < 400:
                                if not logged_ul_srv:
                                    await _emit_log(websocket, "ok", f"Conectado ao servidor de Upload: {srv_name}")
                                    logged_ul_srv = True
                                ul_bytes += len(payload_chunk)
                                sent_this_round = True
                                now = time.perf_counter()
                                elapsed = max(0.05, now - ul_started)
                                ul_mbps_final = round((ul_bytes * 8.0) / (elapsed * 1_000_000.0), 2)
                                pct = min(98.0, 55.0 + (elapsed / ul_target_seconds) * 43.0)
                                if not await _safe_send(
                                    websocket,
                                    {
                                        "type": "speedtest_tick",
                                        "phase": "upload",
                                        "progress": round(pct, 1),
                                        "mbps": ul_mbps_final,
                                        "latency_ms": ul_latencies[-1] if ul_latencies else idle_ms,
                                    },
                                ):
                                    stop_event.set()
                                break
                        except Exception as exc:
                            await _emit_log(websocket, "warn", f"Upload falhou em {srv_name}: {type(exc).__name__}")
                            continue
                    if not sent_this_round:
                        await _emit_log(websocket, "error", "Todos os servidores de upload falharam.")
                        break
        finally:
            ul_done.set()
            await ul_ping_task

        ul_elapsed = max(0.05, time.perf_counter() - ul_started)
        if ul_bytes > 0:
            ul_mbps_final = round((ul_bytes * 8.0) / (ul_elapsed * 1_000_000.0), 2)
        ul_loaded_ms = (
            round(sum(ul_latencies) / len(ul_latencies), 2) if ul_latencies else idle_ms
        )
        await _emit_log(
            websocket,
            "ok",
            f"Upload concluído: {ul_mbps_final:.2f} Mbps (latência sob carga: {ul_loaded_ms if ul_loaded_ms is not None else '—'} ms).",
        )

        # ------------------------------------------------------------------
        # FASE 4: Cálculo Final & Nota de Bufferbloat
        # ------------------------------------------------------------------
        grade, delta_ms, explanation = _grade_bufferbloat(idle_ms, dl_loaded_ms, ul_loaded_ms)
        if dl_warning:
            explanation = f"{dl_warning} {explanation}"

        await _emit_log(websocket, "ok", f"Teste finalizado! Nota de Bufferbloat: {grade} (+{delta_ms} ms).")

        await _safe_send(
            websocket,
            {
                "type": "speedtest_complete",
                "progress": 100.0,
                "server": dl_server_used,
                "download_mbps": dl_mbps_final,
                "upload_mbps": ul_mbps_final,
                "idle_latency_ms": idle_ms,
                "download_latency_ms": dl_loaded_ms,
                "upload_latency_ms": ul_loaded_ms,
                "bufferbloat_delta_ms": delta_ms,
                "bufferbloat_grade": grade,
                "bufferbloat_explanation": explanation,
            },
        )
    except Exception as exc:
        await _emit_log(websocket, "error", f"Exceção inesperada: {exc}")
        await _safe_send(
            websocket,
            {"type": "speedtest_error", "message": f"Erro interno no Speedtest: {exc}"},
        )
    finally:
        stop_event.set()
        listener.cancel()
        try:
            await listener
        except asyncio.CancelledError:
            pass
