import React, { useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Gauge,
  Globe,
  GripVertical,
  Maximize2,
  PhoneCall,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Stethoscope,
  Terminal,
} from "lucide-react";
import { api, WatchlistItem } from "../services/api";
import {
  IncidentItem,
  LanInterfacesResponse,
  MonitorTargetState,
  WanHistoryResponse,
} from "../types/network";

interface OverviewViewProps {
  targets: MonitorTargetState[];
  globalMos: number | null;
  incidents: IncidentItem[];
  trafficSnap: { rx_mbps: number; tx_mbps: number };
  onNavigate: (tab: string) => void;
  onToggleWallboard: () => void;
}

function getMosBadge(mos: number | null) {
  if (mos === null) return { label: "Calculando", cls: "text-slate-400" };
  if (mos >= 4.3) return { label: "Excelente", cls: "text-emerald-400" };
  if (mos >= 4.0) return { label: "Bom", cls: "text-cyan-300" };
  if (mos >= 3.6) return { label: "Regular", cls: "text-amber-400" };
  return { label: "Crítico VoIP", cls: "text-rose-400" };
}

export const OverviewView: React.FC<OverviewViewProps> = ({
  targets,
  globalMos,
  incidents,
  trafficSnap,
  onNavigate,
  onToggleWallboard,
}) => {
  const [lanInfo, setLanInfo] = useState<LanInterfacesResponse | null>(null);
  const [wanData, setWanData] = useState<WanHistoryResponse | null>(null);
  const [watchlist, setWatchlist] = useState<WatchlistItem[]>([]);
  const [checkingWan, setCheckingWan] = useState(false);

  // v6.0: Ordem arrastável dos 6 KPIs executivos persistida em localStorage
  const DEFAULT_KPI_ORDER = ["online", "mos", "traffic", "wan", "ssl", "loss"];
  const [kpiOrder, setKpiOrder] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem("netcore_noc_overview_kpis_v6");
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length === 6) return parsed;
      }
    } catch {
      // ignora
    }
    return DEFAULT_KPI_ORDER;
  });
  const [dragKpi, setDragKpi] = useState<string | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem("netcore_noc_overview_kpis_v6", JSON.stringify(kpiOrder));
    } catch {
      // ignora
    }
  }, [kpiOrder]);

  const dropKpi = (targetKey: string) => {
    if (!dragKpi || dragKpi === targetKey) {
      setDragKpi(null);
      return;
    }
    setKpiOrder((prev) => {
      const next = [...prev];
      const from = next.indexOf(dragKpi);
      const to = next.indexOf(targetKey);
      if (from === -1 || to === -1) return prev;
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      return next;
    });
    setDragKpi(null);
  };

  useEffect(() => {
    api.getLanInterfaces().then(setLanInfo).catch(() => {});
    api.getWanHistory().then(setWanData).catch(() => {});
    api.listWatchlist().then(setWatchlist).catch(() => {});
  }, []);

  const handleCheckWan = async () => {
    setCheckingWan(true);
    try {
      const res = await api.checkWanNow();
      setWanData(res);
    } finally {
      setCheckingWan(false);
    }
  };

  // Cálculo dinâmico do Score de Saúde da Rede (0 a 100)
  const metrics = useMemo(() => {
    const active = targets.filter((t) => !t.paused);
    const online = active.filter((t) => t.status === "online").length;
    const avgLatencyList = active.map((t) => t.avg_ms).filter((v): v is number => v !== null);
    const avgLat = avgLatencyList.length
      ? avgLatencyList.reduce((a, b) => a + b, 0) / avgLatencyList.length
      : null;
    const avgLoss = active.length
      ? active.reduce((a, b) => a + b.packet_loss_pct, 0) / active.length
      : 0;
    const avgJitterList = active.map((t) => t.jitter_ms).filter((v): v is number => v !== null);
    const avgJitter = avgJitterList.length
      ? avgJitterList.reduce((a, b) => a + b, 0) / avgJitterList.length
      : 0;

    let score = 100;
    if (active.length > 0) {
      const onlineRatio = online / active.length;
      score -= (1 - onlineRatio) * 45;
    }
    if (avgLat !== null && avgLat > 40) {
      score -= Math.min(25, (avgLat - 40) * 0.25);
    }
    score -= Math.min(20, avgLoss * 1.5);
    score -= Math.min(10, avgJitter * 0.3);
    score = Math.max(0, Math.min(100, Math.round(score)));

    return {
      total: targets.length,
      online,
      avgLat,
      avgLoss,
      score,
    };
  }, [targets]);

  const nextExpiringSsl = useMemo(() => {
    const valid = watchlist.filter((w) => w.ssl_days_remaining !== null);
    if (valid.length === 0) return null;
    return valid.reduce((min, item) =>
      (item.ssl_days_remaining ?? 9999) < (min.ssl_days_remaining ?? 9999) ? item : min
    );
  }, [watchlist]);

  const mosBadge = getMosBadge(globalMos);
  const scoreColor =
    metrics.score >= 85 ? "#10b981" : metrics.score >= 60 ? "#f59e0b" : "#f43f5e";
  const ringCircumference = 2 * Math.PI * 44;
  const ringOffset = ringCircumference * (1 - metrics.score / 100);

  return (
    <div className="space-y-6">
      {/* Banner Executivo: Score de Saúde + Ações Rápidas */}
      <div className="noc-card noc-card-glow rounded-2xl p-6">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-6">
            {/* Ring SVG Score 0-100 */}
            <div className="relative flex h-28 w-28 shrink-0 items-center justify-center">
              <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90">
                <circle
                  cx="50"
                  cy="50"
                  r="44"
                  fill="none"
                  stroke="rgba(255,255,255,0.08)"
                  strokeWidth="8"
                />
                <circle
                  cx="50"
                  cy="50"
                  r="44"
                  fill="none"
                  stroke={scoreColor}
                  strokeWidth="8"
                  strokeLinecap="round"
                  strokeDasharray={ringCircumference}
                  strokeDashoffset={ringOffset}
                  style={{ transition: "stroke-dashoffset 450ms ease" }}
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <span className="font-mono text-2xl font-black text-white">{metrics.score}</span>
                <span className="font-mono text-[9px] uppercase tracking-wider text-slate-400">
                  SAÚDE
                </span>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-2.5 py-0.5 font-mono text-[10px] noc-accent-text">
                VISÃO EXECUTIVA • APEX STUDIO v5.0
              </div>
              <h2 className="text-xl font-bold text-white">
                {metrics.score >= 85
                  ? "Infraestrutura Operando com Saúde Ótima"
                  : metrics.score >= 60
                    ? "Atenção: Degradação Parcial Detectada"
                    : "Alerta Crítico: Indisponibilidade na Rede"}
              </h2>
              <p className="text-xs text-slate-400 max-w-xl">
                Consolidado em tempo real de {metrics.total} alvos monitorados, qualidade VoIP/Games
                (MOS), tráfego de interface, IP público WAN e certificados SSL.
              </p>
            </div>
          </div>

          {/* Ações Rápidas */}
          <div className="grid grid-cols-2 gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate("diagnostics")}
              className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3.5 py-2.5 text-xs font-semibold text-slate-100 hover:border-cyan-400/50 transition"
            >
              <Stethoscope className="h-4 w-4 noc-accent-text" />
              Diagnóstico
            </button>
            <button
              type="button"
              onClick={() => onNavigate("speedtest")}
              className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3.5 py-2.5 text-xs font-semibold text-slate-100 hover:border-emerald-400/50 transition"
            >
              <Gauge className="h-4 w-4 text-emerald-400" />
              Speedtest
            </button>
            <button
              type="button"
              onClick={onToggleWallboard}
              className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3.5 py-2.5 text-xs font-semibold text-slate-100 hover:border-amber-400/50 transition"
            >
              <Maximize2 className="h-4 w-4 text-amber-400" />
              Modo TV
            </button>
            <button
              type="button"
              onClick={() => onNavigate("console")}
              className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3.5 py-2.5 text-xs font-semibold text-slate-100 hover:border-cyan-400/50 transition"
            >
              <Terminal className="h-4 w-4 noc-accent-text" />
              Console NOC
            </button>
          </div>
        </div>
      </div>

      {/* 6 KPIs Principais Arrastáveis (v6.0 Modular) */}
      <div className="space-y-2">
        <div className="flex items-center justify-between text-[11px] text-slate-500">
          <span>Arraste os widgets KPI abaixo para reorganizar sua Visão Geral</span>
          <button
            type="button"
            onClick={() => setKpiOrder(DEFAULT_KPI_ORDER)}
            className="inline-flex items-center gap-1 hover:text-slate-200"
          >
            <RotateCcw className="h-3 w-3" />
            Resetar Widgets
          </button>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {kpiOrder.map((key) => {
            if (key === "online") {
              return (
                <div
                  key={key}
                  draggable
                  onDragStart={() => setDragKpi(key)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => dropKpi(key)}
                  onClick={() => onNavigate("monitor")}
                  className="noc-card rounded-2xl p-4 cursor-pointer hover:border-white/25"
                >
                  <div className="flex items-center justify-between text-[11px] uppercase tracking-wider text-slate-400">
                    <span className="inline-flex items-center gap-1.5">
                      <GripVertical className="h-3.5 w-3.5 text-slate-600 cursor-grab" />
                      Alvos Online
                    </span>
                    <Activity className="h-4 w-4 text-emerald-400" />
                  </div>
                  <div className="mt-2 font-mono text-2xl font-bold text-white">
                    <span className="text-emerald-400">{metrics.online}</span>
                    <span className="text-slate-600">/{metrics.total}</span>
                  </div>
                  <div className="mt-1 font-mono text-[11px] text-slate-500">
                    Latência média global:{" "}
                    <strong className="text-slate-200">
                      {metrics.avgLat !== null ? `${metrics.avgLat.toFixed(1)} ms` : "—"}
                    </strong>
                  </div>
                </div>
              );
            }
            if (key === "mos") {
              return (
                <div
                  key={key}
                  draggable
                  onDragStart={() => setDragKpi(key)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => dropKpi(key)}
                  className="noc-card rounded-2xl p-4"
                >
                  <div className="flex items-center justify-between text-[11px] uppercase tracking-wider text-slate-400">
                    <span className="inline-flex items-center gap-1.5">
                      <GripVertical className="h-3.5 w-3.5 text-slate-600 cursor-grab" />
                      MOS Score (VoIP / Games)
                    </span>
                    <PhoneCall className="h-4 w-4 noc-accent-text" />
                  </div>
                  <div className="mt-2 flex items-baseline gap-2">
                    <span className="font-mono text-2xl font-bold text-white">
                      {globalMos !== null ? globalMos.toFixed(2) : "—"}
                    </span>
                    <span className="font-mono text-xs text-slate-500">/ 5.00</span>
                    <span className={`ml-auto font-mono text-xs font-bold ${mosBadge.cls}`}>
                      {mosBadge.label}
                    </span>
                  </div>
                  <div className="mt-1 text-[11px] text-slate-500">
                    Modelo ITU-T G.107 E-Model (RTT + Jitter + Perda)
                  </div>
                </div>
              );
            }
            if (key === "traffic") {
              return (
                <div
                  key={key}
                  draggable
                  onDragStart={() => setDragKpi(key)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => dropKpi(key)}
                  onClick={() => onNavigate("traffic")}
                  className="noc-card rounded-2xl p-4 cursor-pointer hover:border-white/25"
                >
                  <div className="flex items-center justify-between text-[11px] uppercase tracking-wider text-slate-400">
                    <span className="inline-flex items-center gap-1.5">
                      <GripVertical className="h-3.5 w-3.5 text-slate-600 cursor-grab" />
                      Throughput Atual
                    </span>
                    <div className="flex items-center gap-1">
                      <ArrowDown className="h-3.5 w-3.5 text-cyan-400" />
                      <ArrowUp className="h-3.5 w-3.5 text-emerald-400" />
                    </div>
                  </div>
                  <div className="mt-2 font-mono text-lg font-bold space-y-0.5">
                    <div className="text-cyan-300">↓ {trafficSnap.rx_mbps.toFixed(2)} Mbps</div>
                    <div className="text-emerald-400">↑ {trafficSnap.tx_mbps.toFixed(2)} Mbps</div>
                  </div>
                </div>
              );
            }
            if (key === "wan") {
              return (
                <div
                  key={key}
                  draggable
                  onDragStart={() => setDragKpi(key)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => dropKpi(key)}
                  onClick={() => onNavigate("lan")}
                  className="noc-card rounded-2xl p-4 cursor-pointer hover:border-white/25"
                >
                  <div className="flex items-center justify-between text-[11px] uppercase tracking-wider text-slate-400">
                    <span className="inline-flex items-center gap-1.5">
                      <GripVertical className="h-3.5 w-3.5 text-slate-600 cursor-grab" />
                      IP Público &amp; NAT/CGNAT
                    </span>
                    <Globe className="h-4 w-4 noc-accent-text" />
                  </div>
                  <div className="mt-2 font-mono text-lg font-bold text-white">
                    {wanData?.current?.public_ipv4 || lanInfo?.public_info.public_ipv4 || "Consultando..."}
                  </div>
                  <div className="mt-1 font-mono text-[11px] text-slate-400">
                    {lanInfo?.public_info.nat_status === "cgnat_detected"
                      ? "CGNAT Detectado"
                      : lanInfo?.public_info.nat_status === "public_direct"
                        ? "IP Público Direto"
                        : "NAT Padrão"}{" "}
                    {wanData?.current?.isp ? `• ${wanData.current.isp}` : ""}
                  </div>
                </div>
              );
            }
            if (key === "ssl") {
              return (
                <div
                  key={key}
                  draggable
                  onDragStart={() => setDragKpi(key)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => dropKpi(key)}
                  onClick={() => onNavigate("watchlist")}
                  className="noc-card rounded-2xl p-4 cursor-pointer hover:border-white/25"
                >
                  <div className="flex items-center justify-between text-[11px] uppercase tracking-wider text-slate-400">
                    <span className="inline-flex items-center gap-1.5">
                      <GripVertical className="h-3.5 w-3.5 text-slate-600 cursor-grab" />
                      Próximo SSL a Vencer
                    </span>
                    <ShieldCheck className="h-4 w-4 text-emerald-400" />
                  </div>
                  {nextExpiringSsl ? (
                    <>
                      <div className="mt-2 font-mono text-2xl font-bold text-white">
                        {nextExpiringSsl.ssl_days_remaining}
                        <span className="ml-1 text-xs font-normal text-slate-400">dias</span>
                      </div>
                      <div className="mt-1 text-[11px] text-slate-400 truncate">
                        {nextExpiringSsl.name} ({nextExpiringSsl.url})
                      </div>
                    </>
                  ) : (
                    <div className="mt-2 text-xs text-slate-500">
                      Verifique a aba Watchlist &amp; SSL.
                    </div>
                  )}
                </div>
              );
            }
            return (
              <div
                key={key}
                draggable
                onDragStart={() => setDragKpi(key)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => dropKpi(key)}
                className="noc-card rounded-2xl p-4"
              >
                <div className="flex items-center justify-between text-[11px] uppercase tracking-wider text-slate-400">
                  <span className="inline-flex items-center gap-1.5">
                    <GripVertical className="h-3.5 w-3.5 text-slate-600 cursor-grab" />
                    Perda Média Global
                  </span>
                  <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                </div>
                <div
                  className={`mt-2 font-mono text-2xl font-bold ${
                    metrics.avgLoss === 0 ? "text-emerald-400" : "text-amber-400"
                  }`}
                >
                  {metrics.avgLoss.toFixed(1)}%
                </div>
                <div className="mt-1 text-[11px] text-slate-500">
                  {incidents.length} evento(s) no log de incidentes SQLite
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Feed Rápido: Últimos 5 Incidentes + Histórico WAN */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        {/* Últimos 5 Incidentes */}
        <section className="noc-card rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
            <h3 className="text-sm font-bold text-slate-100">Últimos 5 Incidentes</h3>
            <span className="font-mono text-[10px] text-slate-500">TEMPO REAL</span>
          </div>
          {incidents.length === 0 ? (
            <div className="py-6 text-center text-xs text-slate-500">
              Nenhum incidente registrado. Operação 100% estável.
            </div>
          ) : (
            <div className="space-y-2">
              {incidents.slice(0, 5).map((inc) => (
                <div
                  key={inc.id}
                  className="flex items-start justify-between gap-3 rounded-xl border border-white/10 bg-black/30 px-3 py-2.5 text-xs"
                >
                  <div className="flex items-start gap-2 min-w-0">
                    {inc.event_type === "recovered" ? (
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 text-emerald-400 shrink-0" />
                    ) : (
                      <AlertTriangle
                        className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${
                          inc.severity === "critical" ? "text-rose-400" : "text-amber-400"
                        }`}
                      />
                    )}
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-200 truncate">
                        {inc.label} <span className="font-mono text-slate-500">({inc.target})</span>
                      </div>
                      <p className="text-[11px] text-slate-400 truncate">{inc.message}</p>
                    </div>
                  </div>
                  <span className="font-mono text-[10px] text-slate-500 shrink-0">
                    {new Date(inc.started_at).toLocaleTimeString("pt-BR")}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* WAN / IP Público Tracker */}
        <section className="noc-card rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
            <h3 className="text-sm font-bold text-slate-100">
              Histórico de IP Público (WAN Tracker)
            </h3>
            <button
              type="button"
              onClick={handleCheckWan}
              disabled={checkingWan}
              className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] text-slate-300 hover:text-white disabled:opacity-50"
            >
              <RefreshCw className={`h-3 w-3 ${checkingWan ? "animate-spin" : ""}`} />
              Verificar WAN
            </button>
          </div>
          {!wanData?.history?.length ? (
            <div className="py-6 text-center text-xs text-slate-500">
              Nenhum registro WAN ainda.
            </div>
          ) : (
            <div className="space-y-2 max-h-64 overflow-y-auto">
              {wanData.history.slice(0, 6).map((row) => (
                <div
                  key={row.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-black/30 px-3 py-2 font-mono text-xs"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-bold noc-accent-text">{row.public_ipv4 || "—"}</span>
                      {row.changed && (
                        <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-bold text-amber-300">
                          IP ALTERADO
                        </span>
                      )}
                    </div>
                    <div className="text-[10px] text-slate-500 truncate">
                      {row.previous_ipv4 ? `${row.previous_ipv4} → ${row.public_ipv4} • ` : ""}
                      {row.isp || row.asn || "Provedor WAN"}
                    </div>
                  </div>
                  <span className="text-[10px] text-slate-500 shrink-0">
                    {new Date(row.checked_at).toLocaleString("pt-BR", {
                      dateStyle: "short",
                      timeStyle: "short",
                    })}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
