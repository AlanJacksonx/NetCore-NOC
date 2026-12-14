from __future__ import annotations

import asyncio
import math
from dataclasses import dataclass, field
from datetime import datetime
from typing import Optional

from fastapi import WebSocket

from app.services.diagnostics import run_traceroute
from app.services.network_utils import ping_once, sanitize_target


@dataclass
class _MtrHopStats:
    hop: int
    ip: Optional[str]
    sent: int = 0
    received: int = 0
    last_ms: Optional[float] = None
    best_ms: Optional[float] = None
    worst_ms: Optional[float] = None
    samples: list[float] = field(default_factory=list)
    jitter_sum: float = 0.0
    jitter_count: int = 0
    last_ok_ms: Optional[float] = None

    def record(self, ok: bool, latency_ms: Optional[float]) -> None:
        self.sent += 1
        if ok and latency_ms is not None:
            self.received += 1
            self.last_ms = latency_ms
            self.samples.append(latency_ms)
            if len(self.samples) > 300:
                self.samples.pop(0)
            if self.best_ms is None or latency_ms < self.best_ms:
                self.best_ms = latency_ms
            if self.worst_ms is None or latency_ms > self.worst_ms:
                self.worst_ms = latency_ms
            if self.last_ok_ms is not None:
                self.jitter_sum += abs(latency_ms - self.last_ok_ms)
                self.jitter_count += 1
            self.last_ok_ms = latency_ms
        else:
            self.last_ms = None

    @property
    def loss_pct(self) -> float:
        if self.sent == 0:
            return 0.0
        return round(((self.sent - self.received) / self.sent) * 100.0, 1)

    @property
    def avg_ms(self) -> Optional[float]:
        if not self.samples:
            return None
        return round(sum(self.samples) / len(self.samples), 2)

    @property
    def stdev_ms(self) -> Optional[float]:
        if len(self.samples) < 2:
            return 0.0 if self.samples else None
        mean = sum(self.samples) / len(self.samples)
        var = sum((x - mean) ** 2 for x in self.samples) / len(self.samples)
        return round(math.sqrt(var), 2)

    @property
    def jitter_ms(self) -> Optional[float]:
        if self.jitter_count > 0:
            return round(self.jitter_sum / self.jitter_count, 2)
        return 0.0 if self.received > 0 else None

    def to_dict(self, is_bottleneck: bool = False) -> dict:
        return {
            "hop": self.hop,
            "ip": self.ip,
            "loss_pct": self.loss_pct,
            "sent": self.sent,
            "received": self.received,
            "last_ms": self.last_ms,
            "avg_ms": self.avg_ms,
            "best_ms": self.best_ms,
            "worst_ms": self.worst_ms,
            "jitter_ms": self.jitter_ms,
            "stdev_ms": self.stdev_ms,
            "is_bottleneck": is_bottleneck,
        }


def _analyze_loss_pattern(hops: list[_MtrHopStats]) -> dict:
    """
    Diferencia perda real de pacotes (propaga até o destino final) vs
    ICMP rate-limit de roteadores intermediários (perda isolada com destino 0%).
    """
    responsive_hops = [h for h in hops if h.ip is not None and h.sent > 0]
    if not responsive_hops:
        return {
            "kind": "initializing",
            "title": "Coletando amostras...",
            "detail": "Aguardando primeiros ciclos de ICMP para classificar a rota.",
        }

    final_hop = responsive_hops[-1]
    intermediate_losses = [
        h for h in responsive_hops[:-1] if h.loss_pct >= 5.0
    ]

    if final_hop.loss_pct >= 5.0:
        # Encontra o primeiro salto onde a perda começou e se manteve
        origin_hop = final_hop.hop
        for h in responsive_hops:
            if h.loss_pct >= 5.0:
                origin_hop = h.hop
                break
        return {
            "kind": "real_loss",
            "title": f"Perda Real de Pacotes Detectada (origem provável: Hop #{origin_hop})",
            "detail": (
                f"O destino final ({final_hop.ip}) apresenta {final_hop.loss_pct:.1f}% de perda. "
                f"Como a perda inicia a partir do salto #{origin_hop} e persiste até o destino, "
                "há indício de congestionamento ou falha real de enlace/roteamento."
            ),
        }

    if intermediate_losses:
        hops_str = ", ".join(f"#{h.hop} ({h.loss_pct:.0f}%)" for h in intermediate_losses[:4])
        return {
            "kind": "icmp_rate_limit",
            "title": "Rate-Limit de ICMP em Roteador Intermediário (Sem Perda Real)",
            "detail": (
                f"Os saltos intermediários {hops_str} descartam respostas ICMP, mas o destino final "
                f"({final_hop.ip}) mantém {final_hop.loss_pct:.1f}% de perda. Isso indica política normal "
                "de priorização de CPU/ICMP nos roteadores de trânsito, sem impacto no tráfego real."
            ),
        }

    return {
        "kind": "healthy",
        "title": "Rota Saudável — 0% de Perda no Destino",
        "detail": (
            f"Todos os {len(responsive_hops)} saltos responsivos até {final_hop.ip} estão estáveis "
            "sem perda real de pacotes."
        ),
    }


async def run_mtr_websocket_session(websocket: WebSocket, raw_target: str) -> None:
    clean_target = sanitize_target(raw_target)
    await websocket.send_json(
        {
            "type": "mtr_status",
            "phase": "discovering",
            "target": clean_target,
            "message": f"Descobrindo saltos até {clean_target} (tracert -d -h 25 -w 800)...",
        }
    )

    trace = await run_traceroute(clean_target, max_hops=25, timeout_ms=800)
    if not trace.hops:
        await websocket.send_json(
            {
                "type": "mtr_error",
                "message": trace.error or "Não foi possível descobrir a rota até o alvo.",
            }
        )
        return

    trackers = [_MtrHopStats(hop=h.hop, ip=h.ip) for h in trace.hops]
    cycle = 0

    await websocket.send_json(
        {
            "type": "mtr_status",
            "phase": "running",
            "target": clean_target,
            "resolved_ip": trace.resolved_ip,
            "total_hops": len(trackers),
            "message": f"Rota descoberta ({len(trackers)} saltos). Iniciando sondagem contínua a cada 1s...",
        }
    )

    stop_event = asyncio.Event()

    async def listen_client() -> None:
        try:
            while not stop_event.is_set():
                msg = await websocket.receive_text()
                if "stop" in msg.lower():
                    stop_event.set()
                    break
        except Exception:
            stop_event.set()

    listener = asyncio.create_task(listen_client())
    try:
        while not stop_event.is_set():
            started = asyncio.get_running_loop().time()
            cycle += 1

            async def probe_hop(tracker: _MtrHopStats) -> None:
                if not tracker.ip:
                    tracker.sent += 1
                    return
                ok, latency, _ = await ping_once(tracker.ip, timeout_ms=850)
                tracker.record(ok, latency)

            await asyncio.gather(*(probe_hop(t) for t in trackers), return_exceptions=True)

            # Identifica salto gargalo (maior média de latência)
            valid = [t for t in trackers if t.avg_ms is not None]
            bottleneck_hop = (
                max(valid, key=lambda t: t.avg_ms if t.avg_ms is not None else -1.0).hop
                if valid
                else None
            )

            analysis = _analyze_loss_pattern(trackers)

            await websocket.send_json(
                {
                    "type": "mtr_update",
                    "target": clean_target,
                    "resolved_ip": trace.resolved_ip,
                    "cycle": cycle,
                    "timestamp": datetime.now().isoformat(),
                    "bottleneck_hop": bottleneck_hop,
                    "analysis": analysis,
                    "hops": [t.to_dict(is_bottleneck=(t.hop == bottleneck_hop)) for t in trackers],
                }
            )

            elapsed = asyncio.get_running_loop().time() - started
            wait_time = max(0.05, 1.0 - elapsed)
            try:
                await asyncio.wait_for(stop_event.wait(), timeout=wait_time)
            except asyncio.TimeoutError:
                pass
    finally:
        stop_event.set()
        listener.cancel()
        try:
            await listener
        except asyncio.CancelledError:
            pass
