import React, { useEffect, useRef, useState } from "react";
import {
  Activity,
  ArrowDown,
  ArrowUp,
  Gauge,
  Loader2,
  Play,
  Square,
  Zap,
} from "lucide-react";
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { getSpeedtestWebSocketPath, openResilientWebSocket } from "../services/api";

interface SpeedtestViewProps {
  onNotify: (type: "success" | "error" | "info", text: string) => void;
}

interface SpeedPoint {
  step: number;
  phase: string;
  mbps: number;
  latency: number | null;
}

interface SpeedtestFinal {
  server: string;
  download_mbps: number;
  upload_mbps: number;
  idle_latency_ms: number | null;
  download_latency_ms: number | null;
  upload_latency_ms: number | null;
  bufferbloat_delta_ms: number;
  bufferbloat_grade: string;
  bufferbloat_explanation: string;
}

const SpeedGauge: React.FC<{ mbps: number; phase: string; progress: number }> = ({
  mbps,
  phase,
  progress,
}) => {
  // Escala logarítmica suave até 1000 Mbps para boa leitura em conexões de 10 a 1000 Mbps
  const clamped = Math.max(0, Math.min(1000, mbps));
  const norm = clamped === 0 ? 0 : Math.min(1, Math.log10(clamped + 1) / Math.log10(1001));
  const radius = 84;
  const circumference = Math.PI * radius; // semicírculo
  const strokeOffset = circumference * (1 - norm);

  const color =
    phase === "upload" ? "#10b981" : phase === "download" ? "#22d3ee" : "#38bdf8";

  return (
    <div className="relative flex flex-col items-center justify-center py-2">
      <svg viewBox="0 0 220 130" className="w-64 h-36 overflow-visible">
        <path
          d="M 26 110 A 84 84 0 0 1 194 110"
          fill="none"
          stroke="#1e293b"
          strokeWidth="14"
          strokeLinecap="round"
        />
        <path
          d="M 26 110 A 84 84 0 0 1 194 110"
          fill="none"
          stroke={color}
          strokeWidth="14"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={strokeOffset}
          style={{
            transition: "stroke-dashoffset 220ms ease-out, stroke 250ms ease",
            filter: `drop-shadow(0 0 10px ${color}66)`,
          }}
        />
        <text
          x="110"
          y="88"
          textAnchor="middle"
          className="fill-white font-mono text-3xl font-bold"
        >
          {mbps.toFixed(1)}
        </text>
        <text
          x="110"
          y="108"
          textAnchor="middle"
          className="fill-slate-400 font-mono text-[11px]"
        >
          Mbps • {progress.toFixed(0)}%
        </text>
      </svg>
    </div>
  );
};

function getGradeStyle(grade: string) {
  if (grade === "A+" || grade === "A") {
    return "border-emerald-500/50 bg-emerald-500/15 text-emerald-300 shadow-[0_0_25px_rgba(16,185,129,0.2)]";
  }
  if (grade === "B") {
    return "border-cyan-500/50 bg-cyan-500/15 text-cyan-300";
  }
  if (grade === "C") {
    return "border-amber-500/50 bg-amber-500/15 text-amber-300";
  }
  return "border-rose-500/50 bg-rose-500/15 text-rose-300";
}

export const SpeedtestView: React.FC<SpeedtestViewProps> = ({ onNotify }) => {
  const [running, setRunning] = useState(false);
  const [phase, setPhase] = useState<string>("idle");
  const [statusMsg, setStatusMsg] = useState(
    "Meça Download, Upload e o aumento de latência sob carga (Bufferbloat)."
  );
  const [progress, setProgress] = useState(0);
  const [liveMbps, setLiveMbps] = useState(0);
  const [idleMs, setIdleMs] = useState<number | null>(null);
  const [dlMbps, setDlMbps] = useState<number | null>(null);
  const [dlLatency, setDlLatency] = useState<number | null>(null);
  const [series, setSeries] = useState<SpeedPoint[]>([]);
  const [result, setResult] = useState<SpeedtestFinal | null>(null);
  const [logs, setLogs] = useState<{ timestamp: string; level: string; text: string }[]>([]);

  const wsRef = useRef<{ close: () => void; send: (data: string) => void } | null>(null);
  const stepRef = useRef(0);

  const stopTest = () => {
    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }
    setRunning(false);
  };

  useEffect(() => {
    return () => stopTest();
  }, []);

  const startTest = () => {
    stopTest();
    setRunning(true);
    setPhase("idle");
    setProgress(0);
    setLiveMbps(0);
    setIdleMs(null);
    setDlMbps(null);
    setDlLatency(null);
    setSeries([]);
    setResult(null);
    setLogs([
      {
        timestamp: new Date().toLocaleTimeString("pt-BR"),
        level: "info",
        text: "Abrindo WebSocket /ws/speedtest...",
      },
    ]);
    stepRef.current = 0;
    setStatusMsg("Conectando ao servidor de Speedtest...");

    wsRef.current = openResilientWebSocket(getSpeedtestWebSocketPath("1.1.1.1"), {
      onMessage: (event) => {
        try {
          const data = JSON.parse(event.data);
          if (data.type === "speedtest_log") {
            setLogs((prev) => [
              ...prev.slice(-25),
              {
                timestamp: data.timestamp || new Date().toLocaleTimeString("pt-BR"),
                level: data.level || "info",
                text: data.text || "",
              },
            ]);
          } else if (data.type === "speedtest_phase") {
            setPhase(data.phase);
            setStatusMsg(data.message || "");
            if (data.idle_ms !== undefined) setIdleMs(data.idle_ms);
            if (data.download_mbps !== undefined) setDlMbps(data.download_mbps);
            if (data.download_latency_ms !== undefined) setDlLatency(data.download_latency_ms);
          } else if (data.type === "speedtest_tick") {
            setPhase(data.phase);
            setProgress(data.progress || 0);
            setLiveMbps(data.mbps || 0);
            stepRef.current += 1;
            setSeries((prev) => [
              ...prev.slice(-80),
              {
                step: stepRef.current,
                phase: data.phase,
                mbps: data.mbps || 0,
                latency: data.latency_ms ?? null,
              },
            ]);
          } else if (data.type === "speedtest_complete") {
            setPhase("complete");
            setProgress(100);
            setLiveMbps(data.download_mbps || 0);
            setResult(data as SpeedtestFinal);
            setStatusMsg(`Teste concluído (${data.server}) — Nota Bufferbloat: ${data.bufferbloat_grade}`);
            setRunning(false);
            onNotify("success", `Speedtest concluído! Nota de Bufferbloat: ${data.bufferbloat_grade}`);
          } else if (data.type === "speedtest_error") {
            setStatusMsg(data.message || "Erro no Speedtest.");
            setRunning(false);
            onNotify("error", data.message || "Falha ao executar Speedtest.");
          }
        } catch {
          // ignora
        }
      },
      onError: (reason) => {
        setStatusMsg(reason);
        setLogs((prev) => [
          ...prev,
          { timestamp: new Date().toLocaleTimeString("pt-BR"), level: "error", text: reason },
        ]);
        setRunning(false);
        onNotify("error", reason);
      },
      onClose: () => {
        wsRef.current = null;
        setRunning(false);
      },
    });
  };

  return (
    <div className="space-y-6">
      {/* Cabeçalho + Velocímetro */}
      <div className="noc-card noc-card-glow rounded-2xl p-6">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-2 max-w-xl">
            <div className="flex items-center gap-2">
              <Gauge className="h-5 w-5 text-cyan-400" />
              <h3 className="text-base font-bold text-white">
                Speedtest Real + Diagnóstico de Bufferbloat
              </h3>
            </div>
            <p className="text-xs leading-relaxed text-slate-400">{statusMsg}</p>

            {/* Barra de Progresso */}
            <div className="pt-1">
              <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-cyan-400 to-emerald-400 transition-all duration-300"
                  style={{ width: `${progress}%` }}
                />
              </div>
            </div>

            <div className="pt-2 flex items-center gap-3">
              {!running ? (
                <button
                  type="button"
                  onClick={startTest}
                  className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-cyan-500 to-emerald-500 px-5 py-2.5 text-sm font-bold text-slate-950 shadow-lg shadow-cyan-500/20 transition hover:brightness-110"
                >
                  <Play className="h-4 w-4" />
                  Iniciar Speedtest &amp; Bufferbloat
                </button>
              ) : (
                <button
                  type="button"
                  onClick={stopTest}
                  className="inline-flex items-center gap-2 rounded-xl border border-rose-500/40 bg-rose-500/20 px-5 py-2.5 text-sm font-bold text-rose-200 hover:bg-rose-500/30"
                >
                  <Square className="h-4 w-4" />
                  Interromper Teste
                </button>
              )}
              {running && (
                <span className="inline-flex items-center gap-1.5 font-mono text-xs text-cyan-300">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Fase: {phase.toUpperCase()}
                </span>
              )}
            </div>
          </div>

          <SpeedGauge mbps={liveMbps} phase={phase} progress={progress} />
        </div>
      </div>

      {/* Cards de Métricas + Nota Bufferbloat */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-5">
        <div className="noc-card rounded-2xl p-4">
          <div className="flex items-center justify-between text-[11px] uppercase tracking-wider text-slate-400">
            <span>Download</span>
            <ArrowDown className="h-4 w-4 text-cyan-400" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold text-cyan-300">
            {result
              ? `${result.download_mbps.toFixed(1)}`
              : dlMbps !== null
                ? `${dlMbps.toFixed(1)}`
                : "—"}
            <span className="ml-1 text-xs font-normal text-slate-500">Mbps</span>
          </div>
        </div>

        <div className="noc-card rounded-2xl p-4">
          <div className="flex items-center justify-between text-[11px] uppercase tracking-wider text-slate-400">
            <span>Upload</span>
            <ArrowUp className="h-4 w-4 text-emerald-400" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold text-emerald-400">
            {result ? `${result.upload_mbps.toFixed(1)}` : "—"}
            <span className="ml-1 text-xs font-normal text-slate-500">Mbps</span>
          </div>
        </div>

        <div className="noc-card rounded-2xl p-4">
          <div className="flex items-center justify-between text-[11px] uppercase tracking-wider text-slate-400">
            <span>Latência Idle</span>
            <Activity className="h-4 w-4 text-slate-400" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold text-slate-100">
            {result?.idle_latency_ms !== undefined && result.idle_latency_ms !== null
              ? `${result.idle_latency_ms.toFixed(1)}`
              : idleMs !== null
                ? `${idleMs.toFixed(1)}`
                : "—"}
            <span className="ml-1 text-xs font-normal text-slate-500">ms</span>
          </div>
        </div>

        <div className="noc-card rounded-2xl p-4">
          <div className="flex items-center justify-between text-[11px] uppercase tracking-wider text-slate-400">
            <span>Sob Carga (DL / UL)</span>
            <Zap className="h-4 w-4 text-amber-400" />
          </div>
          <div className="mt-2 font-mono text-sm font-bold text-amber-300 space-y-0.5">
            <div>
              DL:{" "}
              {result?.download_latency_ms !== undefined && result.download_latency_ms !== null
                ? `${result.download_latency_ms.toFixed(1)} ms`
                : dlLatency !== null
                  ? `${dlLatency.toFixed(1)} ms`
                  : "—"}
            </div>
            <div>
              UL:{" "}
              {result?.upload_latency_ms !== undefined && result.upload_latency_ms !== null
                ? `${result.upload_latency_ms.toFixed(1)} ms`
                : "—"}
            </div>
          </div>
        </div>

        <div className="noc-card rounded-2xl p-4 flex items-center justify-between">
          <div>
            <div className="text-[11px] uppercase tracking-wider text-slate-400">
              Nota Bufferbloat
            </div>
            <div className="mt-1 font-mono text-xs text-slate-500">
              {result ? `+${result.bufferbloat_delta_ms.toFixed(1)} ms sob carga` : "Aguardando"}
            </div>
          </div>
          <div
            className={`flex h-14 w-14 items-center justify-center rounded-2xl border font-mono text-2xl font-black ${
              result ? getGradeStyle(result.bufferbloat_grade) : "border-slate-800 bg-slate-950 text-slate-600"
            }`}
          >
            {result ? result.bufferbloat_grade : "—"}
          </div>
        </div>
      </div>

      {/* Explicação Técnica de Bufferbloat */}
      {result && (
        <div className="noc-card rounded-2xl border-cyan-500/30 p-4">
          <div className="text-xs font-bold uppercase tracking-wider text-cyan-400">
            Diagnóstico Técnico de Bufferbloat ({result.bufferbloat_grade})
          </div>
          <p className="mt-1.5 text-sm leading-relaxed text-slate-200">
            {result.bufferbloat_explanation}
          </p>
        </div>
      )}

      {/* Mini-Log em Tempo Real das Etapas */}
      {logs.length > 0 && (
        <div className="noc-card rounded-2xl p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-2">
            Log em Tempo Real do Motor Speedtest
          </div>
          <div className="max-h-36 overflow-y-auto rounded-xl border border-slate-800 bg-black/50 p-3 font-mono text-[11px] space-y-1">
            {logs.map((entry, idx) => (
              <div key={idx} className="flex items-start gap-2">
                <span className="text-slate-500 shrink-0">[{entry.timestamp}]</span>
                <span
                  className={
                    entry.level === "error"
                      ? "text-rose-400"
                      : entry.level === "warn"
                        ? "text-amber-300"
                        : entry.level === "ok"
                          ? "text-emerald-400"
                          : "text-slate-300"
                  }
                >
                  {entry.text}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Gráfico Combinado: Velocidade (Mbps) + Latência (ms) */}
      <div className="noc-card rounded-2xl p-5">
        <div className="mb-3 flex items-center justify-between">
          <h4 className="text-sm font-semibold text-slate-100">
            Curva de Velocidade (Mbps) vs Latência Sob Carga (ms)
          </h4>
          <div className="flex items-center gap-4 font-mono text-[11px]">
            <span className="text-cyan-400">● Velocidade (Mbps)</span>
            <span className="text-amber-400">● Latência (ms)</span>
          </div>
        </div>
        <div className="h-64 w-full rounded-xl border border-slate-800/70 bg-slate-950/75 p-2">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={series} margin={{ top: 10, right: 12, left: -10, bottom: 0 }}>
              <CartesianGrid stroke="#1e293b" strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="step" stroke="#64748b" tick={{ fontSize: 10, fontFamily: "JetBrains Mono" }} />
              <YAxis
                yAxisId="left"
                stroke="#22d3ee"
                tick={{ fontSize: 10, fontFamily: "JetBrains Mono" }}
                unit="M"
              />
              <YAxis
                yAxisId="right"
                orientation="right"
                stroke="#f59e0b"
                tick={{ fontSize: 10, fontFamily: "JetBrains Mono" }}
                unit="ms"
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: "#0b1120",
                  border: "1px solid #1e293b",
                  borderRadius: "10px",
                  fontFamily: "JetBrains Mono",
                  fontSize: "12px",
                }}
              />
              <Area
                yAxisId="left"
                type="monotone"
                dataKey="mbps"
                name="Velocidade (Mbps)"
                stroke="#22d3ee"
                fill="#22d3ee"
                fillOpacity={0.18}
                strokeWidth={2}
                isAnimationActive={false}
              />
              <Line
                yAxisId="right"
                type="monotone"
                dataKey="latency"
                name="Latência (ms)"
                stroke="#f59e0b"
                strokeWidth={2}
                dot={false}
                isAnimationActive={false}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
};
