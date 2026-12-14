import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Info,
  Loader2,
  Play,
  Route,
  Square,
  Terminal,
} from "lucide-react";
import { getMtrWebSocketPath, openResilientWebSocket } from "../services/api";
import { MtrAnalysis, MtrHopRow } from "../types/network";

interface MtrLiveViewProps {
  initialTarget?: string;
  onNotify: (type: "success" | "error" | "info", text: string) => void;
}

export const MtrLiveView: React.FC<MtrLiveViewProps> = ({ initialTarget, onNotify }) => {
  const [target, setTarget] = useState(initialTarget || "1.1.1.1");
  const [phase, setPhase] = useState<"idle" | "discovering" | "running" | "stopped">("idle");
  const [statusMsg, setStatusMsg] = useState("Informe um IP ou domínio e clique em Iniciar MTR.");
  const [resolvedIp, setResolvedIp] = useState<string | null>(null);
  const [cycle, setCycle] = useState(0);
  const [hops, setHops] = useState<MtrHopRow[]>([]);
  const [analysis, setAnalysis] = useState<MtrAnalysis | null>(null);

  const wsRef = useRef<{ close: () => void; send: (data: string) => void } | null>(null);

  useEffect(() => {
    if (initialTarget) setTarget(initialTarget);
  }, [initialTarget]);

  const stopMtr = () => {
    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }
    setPhase((prev) => (prev === "running" || prev === "discovering" ? "stopped" : prev));
    setStatusMsg("Sessão MTR encerrada.");
  };

  useEffect(() => {
    return () => {
      if (wsRef.current) {
        wsRef.current.close();
      }
    };
  }, []);

  const startMtr = (e?: React.FormEvent) => {
    e?.preventDefault();
    const clean = target.trim();
    if (!clean) {
      onNotify("error", "Informe um alvo válido para o MTR.");
      return;
    }
    stopMtr();
    setHops([]);
    setCycle(0);
    setResolvedIp(null);
    setAnalysis(null);
    setPhase("discovering");
    setStatusMsg(`Conectando ao stream MTR para ${clean}...`);

    wsRef.current = openResilientWebSocket(getMtrWebSocketPath(clean), {
      onMessage: (event) => {
        try {
          const data = JSON.parse(event.data);
          if (data.type === "mtr_status") {
            setPhase(data.phase);
            setStatusMsg(data.message || "");
            if (data.resolved_ip) setResolvedIp(data.resolved_ip);
          } else if (data.type === "mtr_update") {
            setPhase("running");
            setCycle(data.cycle || 0);
            if (data.resolved_ip) setResolvedIp(data.resolved_ip);
            setHops(data.hops || []);
            setAnalysis(data.analysis || null);
          } else if (data.type === "mtr_error") {
            setPhase("stopped");
            setStatusMsg(data.message || "Erro na sessão MTR.");
            onNotify("error", data.message || "Erro ao executar MTR.");
          }
        } catch {
          // ignora
        }
      },
      onError: (reason) => {
        setStatusMsg(reason);
        setPhase("stopped");
        onNotify("error", reason);
      },
      onClose: () => {
        wsRef.current = null;
        setPhase((prev) => (prev === "discovering" || prev === "running" ? "stopped" : prev));
      },
    });
  };

  const maxAvg = useMemo(() => {
    const vals = hops.map((h) => h.avg_ms ?? 0);
    return Math.max(1, ...vals);
  }, [hops]);

  const isRunning = phase === "discovering" || phase === "running";

  return (
    <div className="space-y-5">
      {/* Barra de Controle MTR */}
      <div className="noc-card noc-card-glow rounded-2xl p-5">
        <form onSubmit={startMtr} className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <div className="relative flex-1">
            <Terminal className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-cyan-400" />
            <input
              type="text"
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              disabled={isRunning}
              placeholder="Alvo para MTR contínuo (ex: 1.1.1.1, google.com, 8.8.8.8)"
              className="w-full rounded-xl border border-slate-700 bg-slate-950 py-2.5 pl-10 pr-4 font-mono text-sm text-slate-100 placeholder-slate-500 outline-none focus:border-cyan-400 disabled:opacity-60"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {["1.1.1.1", "8.8.8.8", "cloudflare.com", "google.com"].map((p) => (
              <button
                key={p}
                type="button"
                disabled={isRunning}
                onClick={() => setTarget(p)}
                className="rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-2 font-mono text-xs text-slate-300 hover:border-cyan-500/40 hover:text-cyan-300 disabled:opacity-40"
              >
                {p}
              </button>
            ))}

            {!isRunning ? (
              <button
                type="submit"
                className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-cyan-500 to-emerald-500 px-5 py-2.5 text-sm font-bold text-slate-950 transition hover:brightness-110"
              >
                <Play className="h-4 w-4" />
                Iniciar MTR Ao Vivo
              </button>
            ) : (
              <button
                type="button"
                onClick={stopMtr}
                className="inline-flex items-center gap-2 rounded-xl border border-rose-500/50 bg-rose-500/20 px-5 py-2.5 text-sm font-bold text-rose-200 transition hover:bg-rose-500/30"
              >
                <Square className="h-4 w-4" />
                Parar MTR
              </button>
            )}
          </div>
        </form>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-3 font-mono text-xs text-slate-400">
          <div className="flex items-center gap-2">
            {isRunning && <Loader2 className="h-3.5 w-3.5 animate-spin text-cyan-400" />}
            <span>{statusMsg}</span>
          </div>
          <div className="flex items-center gap-3">
            {resolvedIp && (
              <span>
                Destino: <strong className="text-cyan-300">{resolvedIp}</strong>
              </span>
            )}
            <span>
              Ciclos: <strong className="text-slate-200">{cycle}</strong>
            </span>
          </div>
        </div>
      </div>

      {/* Análise Inteligente: Perda Real vs ICMP Rate-Limit */}
      {analysis && (
        <div
          className={`rounded-2xl border p-4 ${
            analysis.kind === "real_loss"
              ? "border-rose-500/40 bg-rose-950/25"
              : analysis.kind === "icmp_rate_limit"
                ? "border-amber-500/40 bg-amber-950/20"
                : analysis.kind === "healthy"
                  ? "border-emerald-500/35 bg-emerald-950/20"
                  : "border-cyan-500/30 bg-cyan-950/20"
          }`}
        >
          <div className="flex items-start gap-3">
            {analysis.kind === "real_loss" ? (
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-rose-400" />
            ) : analysis.kind === "icmp_rate_limit" ? (
              <Info className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
            ) : (
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" />
            )}
            <div>
              <h4 className="text-sm font-bold text-slate-100">{analysis.title}</h4>
              <p className="mt-1 text-xs leading-relaxed text-slate-300">{analysis.detail}</p>
            </div>
          </div>
        </div>
      )}

      {/* Tabela Terminal NOC */}
      <div className="noc-card overflow-hidden rounded-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 bg-slate-950/70 px-4 py-3">
          <div className="flex items-center gap-2 font-mono text-xs text-slate-300">
            <Route className="h-4 w-4 text-cyan-400" />
            <span>MTR STREAM — {target.toUpperCase()}</span>
          </div>
          <span className="font-mono text-[11px] text-slate-500">
            Atualização contínua 1s • Destaque em âmbar = maior latência média
          </span>
        </div>

        {hops.length === 0 ? (
          <div className="p-12 text-center font-mono text-xs text-slate-500">
            {phase === "discovering"
              ? "Descobrindo todos os saltos da rota com tracert... aguarde alguns segundos."
              : "Nenhum dado de rota carregado. Clique em 'Iniciar MTR Ao Vivo'."}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left font-mono text-xs">
              <thead className="border-b border-slate-800 bg-slate-950 text-[10px] uppercase tracking-wider text-slate-400">
                <tr>
                  <th className="px-3 py-2.5">Hop</th>
                  <th className="px-3 py-2.5">IP do Salto</th>
                  <th className="px-3 py-2.5 text-right">Perda %</th>
                  <th className="px-3 py-2.5 text-right">Env.</th>
                  <th className="px-3 py-2.5 text-right">Último</th>
                  <th className="px-3 py-2.5 text-right">Média</th>
                  <th className="px-3 py-2.5 text-right">Melhor</th>
                  <th className="px-3 py-2.5 text-right">Pior</th>
                  <th className="px-3 py-2.5 text-right">Jitter</th>
                  <th className="px-3 py-2.5 w-40">Latência Visual</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {hops.map((h) => {
                  const pct =
                    h.avg_ms !== null ? Math.max(5, Math.min(100, (h.avg_ms / maxAvg) * 100)) : 0;
                  const rowBg = h.is_bottleneck
                    ? "bg-amber-950/25"
                    : !h.ip
                      ? "bg-slate-950/40 text-slate-500"
                      : "hover:bg-slate-900/50";
                  const lossColor =
                    h.loss_pct === 0
                      ? "text-emerald-400"
                      : h.loss_pct < 25
                        ? "text-amber-400"
                        : "text-rose-400";

                  return (
                    <tr key={h.hop} className={rowBg}>
                      <td className="px-3 py-2.5 font-bold text-slate-400">
                        {String(h.hop).padStart(2, "0")}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex items-center gap-2">
                          <span className={h.ip ? "font-semibold text-slate-200" : "text-slate-600"}>
                            {h.ip || "* (Sem resposta ICMP)"}
                          </span>
                          {h.is_bottleneck && (
                            <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-bold text-amber-300">
                              GARGALO
                            </span>
                          )}
                        </div>
                      </td>
                      <td className={`px-3 py-2.5 text-right font-bold ${lossColor}`}>
                        {h.ip ? `${h.loss_pct.toFixed(1)}%` : "100.0%"}
                      </td>
                      <td className="px-3 py-2.5 text-right text-slate-400">{h.sent}</td>
                      <td className="px-3 py-2.5 text-right text-slate-200">
                        {h.last_ms !== null ? `${h.last_ms.toFixed(1)}ms` : "—"}
                      </td>
                      <td
                        className={`px-3 py-2.5 text-right font-bold ${
                          h.is_bottleneck ? "text-amber-300" : "text-cyan-300"
                        }`}
                      >
                        {h.avg_ms !== null ? `${h.avg_ms.toFixed(1)}ms` : "—"}
                      </td>
                      <td className="px-3 py-2.5 text-right text-emerald-400">
                        {h.best_ms !== null ? `${h.best_ms.toFixed(1)}ms` : "—"}
                      </td>
                      <td className="px-3 py-2.5 text-right text-slate-300">
                        {h.worst_ms !== null ? `${h.worst_ms.toFixed(1)}ms` : "—"}
                      </td>
                      <td className="px-3 py-2.5 text-right text-slate-300">
                        {h.jitter_ms !== null ? `${h.jitter_ms.toFixed(1)}ms` : "—"}
                      </td>
                      <td className="px-3 py-2.5">
                        {h.avg_ms !== null ? (
                          <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
                            <div
                              className={`h-full rounded-full transition-all duration-300 ${
                                h.is_bottleneck
                                  ? "bg-gradient-to-r from-amber-500 to-rose-500"
                                  : h.avg_ms < 40
                                    ? "bg-emerald-400"
                                    : "bg-cyan-400"
                              }`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        ) : (
                          <span className="text-slate-600">---</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
