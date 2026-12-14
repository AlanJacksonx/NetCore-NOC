from __future__ import annotations

import math
import time
from collections import deque
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Optional

from app.database import create_security_event


@dataclass
class _SeriesBaseline:
    samples: deque[float] = field(default_factory=lambda: deque(maxlen=60))
    last_alert_monotonic: float = 0.0

    def stats(self) -> tuple[float, float]:
        n = len(self.samples)
        if n < 8:
            return 0.0, 0.0
        mean = sum(self.samples) / n
        var = sum((x - mean) ** 2 for x in self.samples) / n
        return mean, math.sqrt(var)


class AnomalyEngine:
    """
    Motor de Detecção de Anomalias em Tempo Real (v7.0):
    - Mantém linha de base móvel (média e desvio padrão) por alvo e para Upload/Download.
    - Dispara anomalia quando Z-Score > 2.8 (com cooldown para evitar tempestade de eventos).
    - Mantém lista ativa de anomalias recentes para o cálculo de DEFCON 1–5.
    """

    def __init__(self) -> None:
        self._latency_baselines: dict[str, _SeriesBaseline] = {}
        self._upload_baseline = _SeriesBaseline()
        self._download_baseline = _SeriesBaseline()
        self._active_anomalies: deque[dict] = deque(maxlen=40)
        self._cooldown_sec = 45.0

    async def observe_target(
        self,
        target: str,
        label: str,
        latency_ms: Optional[float],
        mos_score: Optional[float],
        burst_loss: bool,
    ) -> Optional[dict]:
        now = time.monotonic()
        base = self._latency_baselines.setdefault(target, _SeriesBaseline())

        if latency_ms is not None:
            mean, std = base.stats()
            if len(base.samples) >= 10:
                eff_std = max(std, 2.5)
                z = (latency_ms - mean) / eff_std
                if z > 2.8 and latency_ms > (mean + 15.0) and (now - base.last_alert_monotonic) >= self._cooldown_sec:
                    base.last_alert_monotonic = now
                    z_round = round(z, 2)
                    evt = await create_security_event(
                        category="anomaly_latency",
                        severity="high" if z > 4.0 else "medium",
                        title=f"Anomalia Estatística de Latência em {label}",
                        description=(
                            f"Latência saltou para {latency_ms:.1f}ms (base média {mean:.1f}ms ± {std:.1f}ms, "
                            f"Z-Score = {z_round}). Comportamento fora do padrão histórico do alvo {target}."
                        ),
                        source_ip=target,
                        z_score=z_round,
                    )
                    self._active_anomalies.appendleft(evt)
                    base.samples.append(latency_ms)
                    return evt
            base.samples.append(latency_ms)

        if burst_loss and (now - base.last_alert_monotonic) >= self._cooldown_sec:
            base.last_alert_monotonic = now
            evt = await create_security_event(
                category="anomaly_burst_loss",
                severity="high",
                title=f"Rajada de Perda de Pacotes (Burst Loss) em {label}",
                description=f"Detectada perda consecutiva de pacotes no alvo {target} (MOS: {mos_score or '—'}).",
                source_ip=target,
            )
            self._active_anomalies.appendleft(evt)
            return evt

        return None

    async def observe_traffic(self, rx_mbps: float, tx_mbps: float) -> Optional[dict]:
        now = time.monotonic()

        # Upload anômalo (exfiltração ou saturação inesperada)
        u_mean, u_std = self._upload_baseline.stats()
        if len(self._upload_baseline.samples) >= 10 and tx_mbps >= 2.0:
            eff_std = max(u_std, 0.5)
            z = (tx_mbps - u_mean) / eff_std
            if z > 2.8 and (now - self._upload_baseline.last_alert_monotonic) >= self._cooldown_sec:
                self._upload_baseline.last_alert_monotonic = now
                z_round = round(z, 2)
                evt = await create_security_event(
                    category="anomaly_upload",
                    severity="high",
                    title="Pico Anômalo de Upload Detectado",
                    description=(
                        f"Upload atingiu {tx_mbps:.2f} Mbps (média {u_mean:.2f} Mbps, Z-Score = {z_round}). "
                        "Verifique processos ativos em Tráfego & Conexões para descartar exfiltração ou sincronização oculta."
                    ),
                    z_score=z_round,
                )
                self._active_anomalies.appendleft(evt)
                self._upload_baseline.samples.append(tx_mbps)
                self._download_baseline.samples.append(rx_mbps)
                return evt

        self._upload_baseline.samples.append(tx_mbps)
        self._download_baseline.samples.append(rx_mbps)
        return None

    def get_recent_anomalies(self, max_age_seconds: float = 900.0) -> list[dict]:
        now_dt = datetime.now(timezone.utc)
        out: list[dict] = []
        for item in list(self._active_anomalies):
            try:
                ts = datetime.fromisoformat(item["created_at"])
                if ts.tzinfo is None:
                    ts = ts.replace(tzinfo=timezone.utc)
                if (now_dt - ts.astimezone(timezone.utc)).total_seconds() <= max_age_seconds:
                    out.append(item)
            except Exception:
                out.append(item)
        return out


anomaly_engine = AnomalyEngine()
