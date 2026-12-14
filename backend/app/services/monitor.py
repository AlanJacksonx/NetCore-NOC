from __future__ import annotations

import asyncio
import time
import uuid
from collections import deque
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Optional

import httpx
from fastapi import WebSocket

from app.database import (
    create_incident,
    delete_monitor_target_db,
    get_alert_rules,
    list_monitor_targets_db,
    update_alert_rules,
    update_monitor_target_paused_db,
    upsert_monitor_target_db,
)
from app.models import AlertRules, MonitorTargetState, PingPoint
from app.services.anomaly import anomaly_engine
from app.services.network_utils import detect_default_gateway, ping_once, sanitize_target

# Buffer de 5 minutos (300 pontos a 1s) para seletor de janela 30s / 60s / 5min
HISTORY_LIMIT = 300


def compute_mos_score(
    avg_ms: Optional[float],
    jitter_ms: Optional[float],
    loss_pct: float,
) -> tuple[Optional[float], str]:
    if avg_ms is None:
        return None, "N/A"
    jitter = jitter_ms or 0.0
    effective_latency = (avg_ms / 2.0) + (jitter * 2.0) + 10.0
    if effective_latency < 160.0:
        r_factor = 93.2 - (effective_latency / 40.0)
    else:
        r_factor = 93.2 - ((effective_latency - 120.0) / 10.0)
    r_factor = max(0.0, min(100.0, r_factor - (loss_pct * 2.5)))

    if r_factor <= 0.0:
        mos = 1.0
    elif r_factor >= 100.0:
        mos = 4.5
    else:
        mos = 1.0 + (0.035 * r_factor) + (r_factor * (r_factor - 60.0) * (100.0 - r_factor) * 7e-6)
    mos = round(max(1.0, min(5.0, mos)), 2)

    if mos >= 4.3:
        label = "Excelente"
    elif mos >= 4.0:
        label = "Bom"
    elif mos >= 3.6:
        label = "Regular"
    else:
        label = "Crítico"
    return mos, label


def compute_gamer_stability(
    history: deque[PingPoint],
    avg_ms: Optional[float],
    jitter_ms: Optional[float],
    loss_pct: float,
) -> tuple[int, bool, str]:
    """
    Calcula estabilidade gamer sobre a janela recente:
    - lag_spikes: quantidade de picos súbitos (latência > média + 20ms)
    - burst_loss: True se ocorreram >= 2 perdas consecutivas (causa rubberbanding)
    - gamer_grade: S, A, B, C, D ou N/A
    """
    if avg_ms is None or len(history) == 0:
        return 0, False, "N/A"

    recent = list(history)[-60:]
    spike_threshold = avg_ms + 20.0
    lag_spikes = sum(
        1 for p in recent if p.ok and p.latency_ms is not None and p.latency_ms > spike_threshold
    )

    max_consec_loss = 0
    curr_loss = 0
    for p in recent:
        if not p.ok:
            curr_loss += 1
            if curr_loss > max_consec_loss:
                max_consec_loss = curr_loss
        else:
            curr_loss = 0
    burst_loss = max_consec_loss >= 2

    j = jitter_ms or 0.0
    if avg_ms < 25.0 and j < 5.0 and loss_pct == 0.0 and lag_spikes == 0:
        grade = "S"
    elif avg_ms < 45.0 and j < 10.0 and loss_pct < 0.5 and not burst_loss and lag_spikes <= 2:
        grade = "A"
    elif avg_ms < 80.0 and j < 20.0 and loss_pct < 2.0 and not burst_loss:
        grade = "B"
    elif avg_ms < 130.0 and loss_pct < 5.0:
        grade = "C"
    else:
        grade = "D"

    return lag_spikes, burst_loss, grade


async def tcp_ping_once(host: str, port: int, timeout: float = 1.2) -> tuple[bool, Optional[float], Optional[str]]:
    """Mede o tempo de handshake TCP (TCPing) sem precisar de ICMP."""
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
        return True, elapsed_ms, None
    except ConnectionRefusedError:
        return False, None, f"Porta TCP {port} recusada"
    except (asyncio.TimeoutError, TimeoutError):
        return False, None, f"Timeout TCP :{port}"
    except OSError as exc:
        return False, None, f"Erro TCP: {exc.strerror or type(exc).__name__}"


async def http_ping_once(
    target: str,
    port: Optional[int] = None,
    timeout: float = 2.5,
) -> tuple[bool, Optional[float], Optional[str], Optional[int]]:
    """Mede status HTTP + TTFB em ms para monitoramento contínuo."""
    if target.startswith(("http://", "https://")):
        url = target
    else:
        scheme = "http" if port == 80 else "https"
        host_port = f"{target}:{port}" if (port and port not in (80, 443)) else target
        url = f"{scheme}://{host_port}"

    started = time.perf_counter()
    try:
        async with httpx.AsyncClient(
            timeout=httpx.Timeout(timeout),
            follow_redirects=True,
            verify=False,
            headers={"User-Agent": "NetCore-NOC/6.0"},
        ) as client:
            async with client.stream("GET", url) as resp:
                ttfb_ms = round((time.perf_counter() - started) * 1000.0, 2)
                ok = 200 <= resp.status_code < 400
                err = None if ok else f"HTTP {resp.status_code}"
                return ok, ttfb_ms, err, resp.status_code
    except Exception as exc:
        return False, None, f"HTTP erro: {type(exc).__name__}", None


@dataclass
class _TargetTracker:
    id: str
    target: str
    label: str
    group_name: str = "Core"
    interval_seconds: int = 1
    protocol: str = "icmp"
    port: Optional[int] = None
    paused: bool = False
    sent: int = 0
    received: int = 0
    current_ms: Optional[float] = None
    min_ms: Optional[float] = None
    max_ms: Optional[float] = None
    latency_sum: float = 0.0
    jitter_sum: float = 0.0
    jitter_count: int = 0
    last_ok_ms: Optional[float] = None
    last_error: Optional[str] = None
    http_status_code: Optional[int] = None
    consecutive_failures: int = 0
    last_status: str = "initializing"
    incident_started_at: Optional[datetime] = None
    last_spike_alert_at: Optional[datetime] = None
    outages_count: int = 0
    downtime_seconds: float = 0.0
    last_probe_monotonic: float = 0.0
    history: deque[PingPoint] = field(default_factory=lambda: deque(maxlen=HISTORY_LIMIT))

    def record(
        self,
        ok: bool,
        latency_ms: Optional[float],
        error: Optional[str],
        http_code: Optional[int] = None,
    ) -> None:
        now_label = datetime.now().strftime("%H:%M:%S")
        self.sent += 1
        self.last_probe_monotonic = time.monotonic()
        self.http_status_code = http_code

        if ok and latency_ms is not None:
            self.received += 1
            self.consecutive_failures = 0
            self.current_ms = latency_ms
            self.last_error = None
            self.latency_sum += latency_ms
            if self.min_ms is None or latency_ms < self.min_ms:
                self.min_ms = latency_ms
            if self.max_ms is None or latency_ms > self.max_ms:
                self.max_ms = latency_ms
            if self.last_ok_ms is not None:
                self.jitter_sum += abs(latency_ms - self.last_ok_ms)
                self.jitter_count += 1
            self.last_ok_ms = latency_ms
            self.history.append(PingPoint(timestamp=now_label, latency_ms=latency_ms, ok=True))
        else:
            self.consecutive_failures += 1
            self.current_ms = None
            self.last_error = error or "Timeout"
            self.downtime_seconds += float(self.interval_seconds)
            self.history.append(PingPoint(timestamp=now_label, latency_ms=None, ok=False))

    def clear(self) -> None:
        self.sent = 0
        self.received = 0
        self.current_ms = None
        self.min_ms = None
        self.max_ms = None
        self.latency_sum = 0.0
        self.jitter_sum = 0.0
        self.jitter_count = 0
        self.last_ok_ms = None
        self.last_error = None
        self.http_status_code = None
        self.consecutive_failures = 0
        self.last_status = "initializing"
        self.incident_started_at = None
        self.outages_count = 0
        self.downtime_seconds = 0.0
        self.history.clear()

    def compute_status(self, rules: AlertRules) -> str:
        if self.paused:
            return "paused"
        if self.sent == 0:
            return "initializing"
        loss_pct = round(((self.sent - self.received) / self.sent) * 100.0, 1)
        if self.consecutive_failures >= rules.offline_consecutive_failures:
            return "offline"
        if (
            self.current_ms is None
            or self.current_ms >= rules.latency_threshold_ms
            or loss_pct >= rules.packet_loss_threshold_pct
        ):
            return "degraded"
        return "online"

    def to_state(self, rules: AlertRules) -> MonitorTargetState:
        avg_ms = round(self.latency_sum / self.received, 2) if self.received > 0 else None
        jitter_ms = (
            round(self.jitter_sum / self.jitter_count, 2)
            if self.jitter_count > 0
            else 0.0 if self.received > 0 else None
        )
        loss_pct = round(((self.sent - self.received) / self.sent) * 100.0, 1) if self.sent > 0 else 0.0
        sla_pct = round((self.received / self.sent) * 100.0, 2) if self.sent > 0 else 100.0
        mos_score, mos_label = compute_mos_score(avg_ms, jitter_ms, loss_pct)
        lag_spikes, burst_loss, gamer_grade = compute_gamer_stability(
            self.history, avg_ms, jitter_ms, loss_pct
        )
        status = self.compute_status(rules)

        return MonitorTargetState(
            id=self.id,
            target=self.target,
            label=self.label,
            group_name=self.group_name,
            interval_seconds=self.interval_seconds,
            protocol=self.protocol,  # type: ignore[arg-type]
            port=self.port,
            paused=self.paused,
            status=status,  # type: ignore[arg-type]
            current_ms=self.current_ms,
            min_ms=self.min_ms,
            avg_ms=avg_ms,
            max_ms=self.max_ms,
            jitter_ms=jitter_ms,
            packet_loss_pct=loss_pct,
            sla_pct=sla_pct,
            mos_score=mos_score,
            mos_label=mos_label,  # type: ignore[arg-type]
            lag_spikes=lag_spikes,
            burst_loss=burst_loss,
            gamer_grade=gamer_grade,  # type: ignore[arg-type]
            http_status_code=self.http_status_code,
            outages_count=self.outages_count,
            downtime_seconds=round(self.downtime_seconds, 1),
            sent=self.sent,
            received=self.received,
            last_error=self.last_error,
            history=list(self.history),
        )


class MonitorManager:
    def __init__(self) -> None:
        self._targets: dict[str, _TargetTracker] = {}
        self._clients: set[WebSocket] = set()
        self._task: Optional[asyncio.Task[None]] = None
        self._running = False
        self._lock = asyncio.Lock()
        self._rules = AlertRules()
        self._probe_sem = asyncio.Semaphore(30)

    async def load_persisted_targets(self) -> None:
        rows = await list_monitor_targets_db()
        if not rows:
            defaults = [
                ("1.1.1.1", "Cloudflare DNS", "DNS", 1, "icmp", None),
                ("8.8.8.8", "Google DNS", "DNS", 1, "icmp", None),
                ("google.com", "Google", "Core", 1, "icmp", None),
            ]
            for tgt, lbl, grp, iv, proto, port in defaults:
                tid = uuid.uuid4().hex[:10]
                self._targets[tid] = _TargetTracker(
                    id=tid,
                    target=tgt,
                    label=lbl,
                    group_name=grp,
                    interval_seconds=iv,
                    protocol=proto,
                    port=port,
                )
                await upsert_monitor_target_db(tid, tgt, lbl, grp, iv, False, proto, port)
        else:
            for r in rows:
                self._targets[r["id"]] = _TargetTracker(
                    id=r["id"],
                    target=r["target"],
                    label=r["label"],
                    group_name=r.get("group_name") or "Core",
                    interval_seconds=int(r.get("interval_seconds") or 1),
                    protocol=r.get("protocol") or "icmp",
                    port=r.get("port"),
                    paused=bool(r.get("paused")),
                )

    async def load_rules(self) -> AlertRules:
        data = await get_alert_rules()
        self._rules = AlertRules(**data)
        return self._rules

    def get_rules(self) -> AlertRules:
        return self._rules

    async def set_rules(self, rules: AlertRules) -> AlertRules:
        saved = await update_alert_rules(
            rules.latency_threshold_ms,
            rules.packet_loss_threshold_pct,
            rules.offline_consecutive_failures,
        )
        self._rules = AlertRules(**saved)
        await self._broadcast()
        return self._rules

    async def start(self) -> None:
        if self._running:
            return
        await self.load_rules()
        await self.load_persisted_targets()
        self._running = True
        self._task = asyncio.create_task(self._loop(), name="netcore-monitor-loop")

    async def stop(self) -> None:
        self._running = False
        if self._task:
            self._task.cancel()
            try:
                await self._task
            except asyncio.CancelledError:
                pass
            self._task = None

    async def connect(self, websocket: WebSocket) -> None:
        await websocket.accept()
        self._clients.add(websocket)
        await websocket.send_json(self.get_snapshot())

    def disconnect(self, websocket: WebSocket) -> None:
        self._clients.discard(websocket)

    def get_snapshot(self) -> dict:
        states = [t.to_state(self._rules) for t in self._targets.values()]
        mos_vals = [s.mos_score for s in states if s.mos_score is not None]
        global_mos = round(sum(mos_vals) / len(mos_vals), 2) if mos_vals else None
        return {
            "type": "monitor_update",
            "timestamp": datetime.now().isoformat(),
            "rules": self._rules.model_dump(),
            "global_mos": global_mos,
            "targets": [s.model_dump() for s in states],
        }

    async def add_target(
        self,
        target: str,
        label: Optional[str] = None,
        group_name: str = "Core",
        interval_seconds: int = 1,
        protocol: str = "icmp",
        port: Optional[int] = None,
    ) -> MonitorTargetState:
        proto = (protocol or "icmp").lower()
        if proto not in ("icmp", "tcp", "http"):
            proto = "icmp"
        if proto == "tcp" and not port:
            port = 443

        clean = sanitize_target(target)
        grp = (group_name or "Core").strip() or "Core"
        iv = max(1, min(30, int(interval_seconds or 1)))

        # Chave única composta se o usuário quiser monitorar o mesmo host em protocolos/portas diferentes
        unique_key = clean if proto == "icmp" else f"{clean}:{port}" if (proto == "tcp" and port) else f"{proto}://{clean}"

        async with self._lock:
            for existing in self._targets.values():
                existing_key = (
                    existing.target
                    if existing.protocol == "icmp"
                    else f"{existing.target}:{existing.port}"
                    if (existing.protocol == "tcp" and existing.port)
                    else f"{existing.protocol}://{existing.target}"
                )
                if existing_key.lower() == unique_key.lower():
                    if label:
                        existing.label = label.strip()
                    existing.group_name = grp
                    existing.interval_seconds = iv
                    existing.protocol = proto
                    existing.port = port
                    await upsert_monitor_target_db(
                        existing.id,
                        existing.target,
                        existing.label,
                        grp,
                        iv,
                        existing.paused,
                        proto,
                        port,
                    )
                    state = existing.to_state(self._rules)
                    await self._broadcast()
                    return state

            tid = uuid.uuid4().hex[:10]
            lbl = (label or clean).strip()
            tracker = _TargetTracker(
                id=tid,
                target=clean,
                label=lbl,
                group_name=grp,
                interval_seconds=iv,
                protocol=proto,
                port=port,
            )
            self._targets[tid] = tracker
            await upsert_monitor_target_db(tid, clean, lbl, grp, iv, False, proto, port)
            state = tracker.to_state(self._rules)

        await self._broadcast()
        return state

    async def add_targets_bulk(
        self,
        raw_targets: list[str],
        group_name: str = "Importados",
        interval_seconds: int = 2,
    ) -> dict:
        added: list[MonitorTargetState] = []
        skipped: list[dict] = []
        grp = (group_name or "Importados").strip() or "Importados"
        iv = max(1, min(30, int(interval_seconds or 2)))

        for line in raw_targets:
            item = (line or "").strip()
            if not item or item.startswith("#"):
                continue
            if "|" in item:
                host_part, label_part = [p.strip() for p in item.split("|", 1)]
            elif "," in item:
                host_part, label_part = [p.strip() for p in item.split(",", 1)]
            else:
                host_part, label_part = item, None

            try:
                st = await self.add_target(host_part, label_part, grp, iv)
                added.append(st)
            except ValueError as exc:
                skipped.append({"input": item, "reason": str(exc)})

        return {
            "added_count": len(added),
            "skipped_count": len(skipped),
            "added": [a.model_dump() for a in added],
            "skipped": skipped,
        }

    async def add_gateway_target(self) -> Optional[MonitorTargetState]:
        gw = await detect_default_gateway()
        if not gw:
            return None
        return await self.add_target(gw, "Gateway Padrão", "Core", 1, "icmp", None)

    async def remove_target(self, target_id: str) -> bool:
        async with self._lock:
            removed = self._targets.pop(target_id, None) is not None
        if removed:
            await delete_monitor_target_db(target_id)
            await self._broadcast()
        return removed

    async def toggle_target(self, target_id: str) -> Optional[MonitorTargetState]:
        async with self._lock:
            tracker = self._targets.get(target_id)
            if not tracker:
                return None
            tracker.paused = not tracker.paused
            await update_monitor_target_paused_db(target_id, tracker.paused)
            state = tracker.to_state(self._rules)
        await self._broadcast()
        return state

    async def clear_target(self, target_id: str) -> Optional[MonitorTargetState]:
        async with self._lock:
            tracker = self._targets.get(target_id)
            if not tracker:
                return None
            tracker.clear()
            state = tracker.to_state(self._rules)
        await self._broadcast()
        return state

    async def pause_all(self) -> None:
        async with self._lock:
            for tracker in self._targets.values():
                tracker.paused = True
                await update_monitor_target_paused_db(tracker.id, True)
        await self._broadcast()

    async def resume_all(self) -> None:
        async with self._lock:
            for tracker in self._targets.values():
                tracker.paused = False
                await update_monitor_target_paused_db(tracker.id, False)
        await self._broadcast()

    async def clear_all(self) -> None:
        async with self._lock:
            for tracker in self._targets.values():
                tracker.clear()
        await self._broadcast()

    async def _send_to_all(self, payload: dict) -> None:
        if not self._clients:
            return
        dead: list[WebSocket] = []
        for ws in list(self._clients):
            try:
                await ws.send_json(payload)
            except Exception:
                dead.append(ws)
        for ws in dead:
            self._clients.discard(ws)

    async def _broadcast(self) -> None:
        await self._send_to_all(self.get_snapshot())

    async def _check_incidents(self, tracker: _TargetTracker) -> None:
        prev = tracker.last_status
        curr = tracker.compute_status(self._rules)
        now = datetime.now(timezone.utc).astimezone()

        if prev == "initializing":
            tracker.last_status = curr
            if curr == "offline":
                tracker.outages_count += 1
                tracker.incident_started_at = now
                inc = await create_incident(
                    target_id=tracker.id,
                    target=tracker.target,
                    label=tracker.label,
                    event_type="offline",
                    severity="critical",
                    message=f"Alvo {tracker.label} ({tracker.target}) iniciou offline.",
                    started_at=now.isoformat(),
                )
                await self._send_to_all({"type": "incident_event", "incident": inc})
            return

        if curr == "offline" and prev != "offline":
            tracker.outages_count += 1
            tracker.incident_started_at = now
            inc = await create_incident(
                target_id=tracker.id,
                target=tracker.target,
                label=tracker.label,
                event_type="offline",
                severity="critical",
                message=f"Queda detectada em {tracker.label} ({tracker.target}) — {tracker.consecutive_failures} falhas consecutivas.",
                started_at=now.isoformat(),
            )
            await self._send_to_all({"type": "incident_event", "incident": inc})

        elif curr == "online" and prev in ("offline", "degraded"):
            duration = (
                round((now - tracker.incident_started_at).total_seconds(), 1)
                if tracker.incident_started_at
                else None
            )
            dur_str = f" após {duration:.0f}s" if duration is not None else ""
            inc = await create_incident(
                target_id=tracker.id,
                target=tracker.target,
                label=tracker.label,
                event_type="recovered",
                severity="info",
                message=f"Recuperado: {tracker.label} ({tracker.target}) voltou a operar normalmente{dur_str}.",
                started_at=(tracker.incident_started_at or now).isoformat(),
                resolved_at=now.isoformat(),
                duration_seconds=duration,
            )
            tracker.incident_started_at = None
            await self._send_to_all({"type": "incident_event", "incident": inc})

        elif curr == "degraded" and prev == "online":
            can_alert = (
                tracker.last_spike_alert_at is None
                or (now - tracker.last_spike_alert_at).total_seconds() >= 30
            )
            if can_alert:
                tracker.incident_started_at = now
                tracker.last_spike_alert_at = now
                if tracker.current_ms is not None and tracker.current_ms >= self._rules.latency_threshold_ms:
                    msg = f"Pico de latência em {tracker.label} ({tracker.target}): {tracker.current_ms:.1f}ms."
                    ev_type = "latency_spike"
                else:
                    msg = f"Degradação em {tracker.label} ({tracker.target}): perda de pacotes ou timeout."
                    ev_type = "degraded"
                inc = await create_incident(
                    target_id=tracker.id,
                    target=tracker.target,
                    label=tracker.label,
                    event_type=ev_type,
                    severity="warning",
                    message=msg,
                    started_at=now.isoformat(),
                )
                await self._send_to_all({"type": "incident_event", "incident": inc})

        tracker.last_status = curr

    async def _probe_target(self, tracker: _TargetTracker) -> None:
        async with self._probe_sem:
            if tracker.protocol == "tcp":
                ok, latency_ms, error = await tcp_ping_once(
                    tracker.target, tracker.port or 443, timeout=1.2
                )
                tracker.record(ok, latency_ms, error)
            elif tracker.protocol == "http":
                ok, latency_ms, error, code = await http_ping_once(
                    tracker.target, tracker.port, timeout=2.5
                )
                tracker.record(ok, latency_ms, error, http_code=code)
            else:
                ok, latency_ms, error = await ping_once(tracker.target, timeout_ms=900)
                tracker.record(ok, latency_ms, error)
            await self._check_incidents(tracker)
            state = tracker.to_state(self._rules)
            await anomaly_engine.observe_target(
                target=tracker.target,
                label=tracker.label,
                latency_ms=tracker.current_ms,
                mos_score=state.mos_score,
                burst_loss=state.burst_loss,
            )

    async def _loop(self) -> None:
        while self._running:
            started = asyncio.get_running_loop().time()
            now_mono = time.monotonic()

            due_trackers = [
                t
                for t in list(self._targets.values())
                if not t.paused
                and (
                    t.last_probe_monotonic == 0.0
                    or (now_mono - t.last_probe_monotonic) >= (t.interval_seconds - 0.15)
                )
            ]

            if due_trackers:
                await asyncio.gather(
                    *(self._probe_target(t) for t in due_trackers),
                    return_exceptions=True,
                )

            await self._broadcast()

            elapsed = asyncio.get_running_loop().time() - started
            sleep_for = max(0.05, 1.0 - elapsed)
            await asyncio.sleep(sleep_for)


monitor_manager = MonitorManager()
