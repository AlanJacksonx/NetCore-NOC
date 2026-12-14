import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  ArrowDown,
  ArrowUp,
  Cable,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  Search,
  ShieldBan,
  Stethoscope,
  Wifi,
  WifiOff,
} from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  ActiveConnectionsResponse,
  api,
  getTrafficWebSocketPath,
  openResilientWebSocket,
  ResilientWebSocket,
} from "../services/api";

export interface TrafficTick {
  timestamp: string;
  interface?: string;
  rx_kbps: number;
  tx_kbps: number;
  rx_mbps: number;
  tx_mbps: number;
  rx_pps: number;
  tx_pps: number;
  peak_rx_mbps: number;
  peak_tx_mbps: number;
  session_rx_mb: number;
  session_tx_mb: number;
}

interface TrafficViewProps {
  onInspectRemoteIp: (ip: string) => void;
  onMonitorRemoteIp: (ip: string, label?: string) => void;
  onBlockRemoteIp?: (ip: string) => void;
  onNotify: (type: "success" | "error" | "info", text: string) => void;
}

const PAGE_SIZE = 50;

export const TrafficView: React.FC<TrafficViewProps> = ({
  onInspectRemoteIp,
  onMonitorRemoteIp,
  onBlockRemoteIp,
  onNotify,
}) => {
  const [interfaces, setInterfaces] = useState<string[]>(["ALL"]);
  const [selectedIface, setSelectedIface] = useState<string>("ALL");
  const [history, setHistory] = useState<TrafficTick[]>([]);
  const [latest, setLatest] = useState<TrafficTick | null>(null);
  const [wsStatus, setWsStatus] = useState<"connected" | "reconnecting" | "disconnected">(
    "reconnecting"
  );

  const [connData, setConnData] = useState<ActiveConnectionsResponse | null>(null);
  const [stateFilter, setStateFilter] = useState<string>("ESTABLISHED");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);

  const wsRef = useRef<ResilientWebSocket | null>(null);

  // Carrega interfaces disponíveis
  useEffect(() => {
    api
      .getTrafficInterfaces()
      .then((res) => {
        if (res.interfaces?.length) setInterfaces(res.interfaces);
      })
      .catch(() => {});
  }, []);

  // Modo Zero-Waste: conecta /ws/traffic APENAS enquanto esta aba está montada (cleanup estrito)
  useEffect(() => {
    setHistory([]);
    setLatest(null);
    const socket = openResilientWebSocket(
      getTrafficWebSocketPath(selectedIface),
      {
        onStatusChange: (st) => setWsStatus(st),
        onMessage: (event) => {
          try {
            const data = JSON.parse(event.data);
            if (data.type === "traffic_update") {
              const tick: TrafficTick = data;
              setLatest(tick);
              setHistory((prev) => [...prev.slice(-59), tick]);
            }
          } catch {
            // ignora
          }
        },
        onError: (reason) => {
          onNotify("error", reason);
        },
      },
      { autoReconnect: true, maxRetries: 4 }
    );
    wsRef.current = socket;

    return () => {
      socket.close();
      wsRef.current = null;
    };
  }, [selectedIface, onNotify]);

  const loadConnections = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getConnections(stateFilter, search.trim() || undefined);
      setConnData(res);
      setPage(1);
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "Erro ao listar conexões ativas.");
    } finally {
      setLoading(false);
    }
  }, [stateFilter, search, onNotify]);

  useEffect(() => {
    const t = setTimeout(loadConnections, 200);
    return () => clearTimeout(t);
  }, [loadConnections]);

  const isInspectableIp = (ip: string) =>
    Boolean(ip && ip !== "*" && ip !== "0.0.0.0" && ip !== "::" && ip !== "127.0.0.1" && ip !== "::1");

  const totalConns = connData?.connections.length || 0;
  const totalPages = Math.max(1, Math.ceil(totalConns / PAGE_SIZE));
  const pagedConns = useMemo(() => {
    const list = connData?.connections || [];
    const start = (page - 1) * PAGE_SIZE;
    return list.slice(start, start + PAGE_SIZE);
  }, [connData, page]);

  return (
    <div className="space-y-6">
      {/* KPIs de Tráfego */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="noc-card rounded-2xl p-4">
          <div className="flex items-center justify-between text-[11px] uppercase tracking-wider text-slate-400">
            <span>Download Atual</span>
            <ArrowDown className="h-4 w-4 text-cyan-400" />
          </div>
          <div className="mt-1.5 font-mono text-2xl font-bold text-cyan-300">
            {latest ? latest.rx_mbps.toFixed(2) : "0.00"}
            <span className="ml-1 text-xs font-normal text-slate-500">Mbps</span>
          </div>
          <div className="mt-0.5 font-mono text-[11px] text-slate-500">
            {latest ? `${latest.rx_kbps.toFixed(1)} KB/s • ${latest.rx_pps.toFixed(0)} pkt/s` : "—"}
          </div>
        </div>

        <div className="noc-card rounded-2xl p-4">
          <div className="flex items-center justify-between text-[11px] uppercase tracking-wider text-slate-400">
            <span>Upload Atual</span>
            <ArrowUp className="h-4 w-4 text-emerald-400" />
          </div>
          <div className="mt-1.5 font-mono text-2xl font-bold text-emerald-400">
            {latest ? latest.tx_mbps.toFixed(2) : "0.00"}
            <span className="ml-1 text-xs font-normal text-slate-500">Mbps</span>
          </div>
          <div className="mt-0.5 font-mono text-[11px] text-slate-500">
            {latest ? `${latest.tx_kbps.toFixed(1)} KB/s • ${latest.tx_pps.toFixed(0)} pkt/s` : "—"}
          </div>
        </div>

        <div className="noc-card rounded-2xl p-4">
          <div className="flex items-center justify-between text-[11px] uppercase tracking-wider text-slate-400">
            <span>Pico da Sessão</span>
            <Activity className="h-4 w-4 text-amber-400" />
          </div>
          <div className="mt-1.5 font-mono text-sm font-bold space-y-0.5">
            <div className="text-cyan-300">
              ↓ {latest ? `${latest.peak_rx_mbps.toFixed(2)} Mbps` : "—"}
            </div>
            <div className="text-emerald-400">
              ↑ {latest ? `${latest.peak_tx_mbps.toFixed(2)} Mbps` : "—"}
            </div>
          </div>
        </div>

        <div className="noc-card rounded-2xl p-4">
          <div className="flex items-center justify-between text-[11px] uppercase tracking-wider text-slate-400">
            <span>Total Trafegado</span>
            <Cable className="h-4 w-4 text-cyan-400" />
          </div>
          <div className="mt-1.5 font-mono text-sm font-bold space-y-0.5">
            <div className="text-slate-200">
              RX: {latest ? `${latest.session_rx_mb.toFixed(2)} MB` : "0.00 MB"}
            </div>
            <div className="text-slate-400">
              TX: {latest ? `${latest.session_tx_mb.toFixed(2)} MB` : "0.00 MB"}
            </div>
          </div>
        </div>
      </div>

      {/* Gráfico de Área Ao Vivo + Seletor de Interface */}
      <div className="noc-card noc-card-glow rounded-2xl p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-slate-100">
              Throughput da Interface em Tempo Real (Mbps)
            </h3>
            <p className="text-xs text-slate-500">
              Modo Zero-Waste: WebSocket ativo somente nesta aba • Interface:{" "}
              <span className="font-mono text-cyan-300">
                {selectedIface === "ALL" ? "Todas as Interfaces" : selectedIface}
              </span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={selectedIface}
              onChange={(e) => setSelectedIface(e.target.value)}
              className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 font-mono text-xs text-cyan-300 outline-none focus:border-cyan-400"
            >
              {interfaces.map((iface) => (
                <option key={iface} value={iface}>
                  {iface === "ALL" ? "Todas as Interfaces" : iface}
                </option>
              ))}
            </select>

            {wsStatus === "disconnected" ? (
              <button
                type="button"
                onClick={() => wsRef.current?.reconnectNow()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 font-mono text-xs font-semibold text-amber-300 hover:bg-amber-500/25"
              >
                <WifiOff className="h-3.5 w-3.5" />
                Reconectar Stream
              </button>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5 font-mono text-[11px] text-emerald-300">
                <Wifi className="h-3 w-3" />
                {wsStatus === "connected" ? "Stream 1s" : "Conectando..."}
              </span>
            )}
          </div>
        </div>

        <div className="h-60 w-full rounded-xl border border-slate-800/70 bg-slate-950/75 p-2">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={history} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
              <CartesianGrid stroke="#1e293b" strokeDasharray="3 3" vertical={false} />
              <XAxis
                dataKey="timestamp"
                stroke="#64748b"
                tick={{ fontSize: 10, fontFamily: "JetBrains Mono" }}
                minTickGap={20}
              />
              <YAxis
                stroke="#64748b"
                tick={{ fontSize: 10, fontFamily: "JetBrains Mono" }}
                unit="M"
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
                type="monotone"
                dataKey="rx_mbps"
                name="Download (Mbps)"
                stroke="#22d3ee"
                fill="#22d3ee"
                fillOpacity={0.2}
                strokeWidth={2}
                isAnimationActive={false}
              />
              <Area
                type="monotone"
                dataKey="tx_mbps"
                name="Upload (Mbps)"
                stroke="#10b981"
                fill="#10b981"
                fillOpacity={0.18}
                strokeWidth={2}
                isAnimationActive={false}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Tabela de Conexões Ativas Paginada + Botão Monitorar IP */}
      <div className="noc-card rounded-2xl p-5 space-y-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-bold text-slate-100 mr-2">
              Conexões Ativas (netstat -ano)
            </h3>
            {[
              { id: "ESTABLISHED", label: `ESTABLISHED (${connData?.summary.established ?? 0})` },
              { id: "LISTENING", label: `LISTENING (${connData?.summary.listening ?? 0})` },
              { id: "TIME_WAIT", label: `TIME_WAIT (${connData?.summary.time_wait ?? 0})` },
              { id: "ALL", label: `TODAS (${connData?.summary.total ?? 0})` },
            ].map((st) => (
              <button
                key={st.id}
                type="button"
                onClick={() => setStateFilter(st.id)}
                className={`rounded-lg border px-2.5 py-1 font-mono text-[11px] font-semibold transition ${
                  stateFilter === st.id
                    ? "noc-nav-active"
                    : "border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200"
                }`}
              >
                {st.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <div className="relative flex-1 sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filtrar processo, IP, porta, PID..."
                className="w-full rounded-xl border border-slate-800 bg-slate-950 py-1.5 pl-9 pr-3 text-xs text-slate-200 outline-none focus:border-cyan-500/60"
              />
            </div>
            <button
              type="button"
              onClick={loadConnections}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-cyan-300 hover:border-cyan-500/40 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              Atualizar
            </button>
          </div>
        </div>

        <div className="max-h-96 overflow-auto rounded-xl border border-slate-800">
          <table className="w-full text-left font-mono text-xs">
            <thead className="sticky top-0 bg-slate-950 text-[10px] uppercase tracking-wider text-slate-400">
              <tr>
                <th className="px-3 py-2.5">Proto</th>
                <th className="px-3 py-2.5">Processo (PID)</th>
                <th className="px-3 py-2.5">Endereço Local</th>
                <th className="px-3 py-2.5">Endereço Remoto</th>
                <th className="px-3 py-2.5">Estado</th>
                <th className="px-3 py-2.5 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {pagedConns.map((c, idx) => (
                <tr key={`${c.pid}-${c.local_port}-${c.remote_ip}-${idx}`} className="hover:bg-slate-900/50">
                  <td className="px-3 py-2 text-slate-400">{c.proto}</td>
                  <td className="px-3 py-2">
                    <span className="font-sans font-semibold text-slate-200">{c.process}</span>
                    <span className="ml-1.5 text-[10px] text-slate-500">#{c.pid}</span>
                  </td>
                  <td className="px-3 py-2 text-slate-300">
                    {c.local_ip}:{c.local_port ?? "*"}
                  </td>
                  <td className="px-3 py-2 text-cyan-300">
                    {c.remote_ip}:{c.remote_port ?? "*"}
                  </td>
                  <td className="px-3 py-2">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        c.state === "ESTABLISHED"
                          ? "bg-emerald-500/15 text-emerald-300"
                          : c.state === "LISTENING"
                            ? "bg-cyan-500/15 text-cyan-300"
                            : "bg-slate-800 text-slate-400"
                      }`}
                    >
                      {c.state}
                    </span>
                  </td>
                  <td className="px-3 py-2 text-right whitespace-nowrap">
                    {isInspectableIp(c.remote_ip) ? (
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onMonitorRemoteIp(c.remote_ip, c.process)}
                          className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2 py-1 text-[11px] font-sans font-medium text-emerald-300 hover:bg-emerald-500/20"
                        >
                          <Activity className="h-3 w-3" />
                          Monitorar IP
                        </button>
                        <button
                          type="button"
                          onClick={() => onInspectRemoteIp(c.remote_ip)}
                          className="inline-flex items-center gap-1 rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-2 py-1 text-[11px] font-sans font-medium text-cyan-300 hover:bg-cyan-500/20"
                        >
                          <Stethoscope className="h-3 w-3" />
                          Diagnosticar
                        </button>
                        {onBlockRemoteIp && (
                          <button
                            type="button"
                            onClick={() => onBlockRemoteIp(c.remote_ip)}
                            title="Gerar regra de bloqueio de Firewall para este IP"
                            className="inline-flex items-center gap-1 rounded-lg border border-rose-500/35 bg-rose-500/15 px-2 py-1 text-[11px] font-sans font-medium text-rose-200 hover:bg-rose-500/25"
                          >
                            <ShieldBan className="h-3 w-3" />
                            Bloquear
                          </button>
                        )}
                      </div>
                    ) : (
                      <span className="text-slate-600">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Paginação 60 FPS */}
        {totalPages > 1 && (
          <div className="flex items-center justify-between font-mono text-xs text-slate-400">
            <span>
              Página {page} de {totalPages} ({totalConns} registros)
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="rounded-lg border border-slate-800 bg-slate-900 p-1.5 hover:text-white disabled:opacity-40"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="rounded-lg border border-slate-800 bg-slate-900 p-1.5 hover:text-white disabled:opacity-40"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
