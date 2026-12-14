import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  Columns2,
  Download,
  Eraser,
  Expand,
  FileUp,
  GitCompare,
  GripVertical,
  Grid3X3,
  LayoutGrid,
  Pause,
  Pin,
  Play,
  Plus,
  Radar,
  RotateCcw,
  Router,
  Search,
  Stethoscope,
  Table2,
  Trash2,
  X,
} from "lucide-react";
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { api } from "../services/api";
import { MonitorTargetState, PingPoint } from "../types/network";

interface LiveMonitorProps {
  targets: MonitorTargetState[];
  wsStatus: "connected" | "reconnecting" | "disconnected";
  wallboardMode?: boolean;
  onQuickDiagnose: (target: string) => void;
  onNotify: (type: "success" | "error" | "info", text: string) => void;
}

type ViewMode = "grid" | "table" | "tiles";
type TimeWindow = 30 | 60 | 300;

interface MonitorLayoutPrefs {
  order: string[];
  pinned: string[];
  wide: string[];
  viewMode: ViewMode;
  timeWindow: TimeWindow;
}

const LAYOUT_KEY = "netcore_noc_monitor_layout_v6";
const DEFAULT_GROUPS = ["Core", "DNS", "Games", "Clientes", "Servidores", "Importados"];

function loadLayoutPrefs(): MonitorLayoutPrefs {
  try {
    const raw = localStorage.getItem(LAYOUT_KEY);
    if (!raw) return { order: [], pinned: [], wide: [], viewMode: "grid", timeWindow: 60 };
    const p = JSON.parse(raw) as Partial<MonitorLayoutPrefs>;
    return {
      order: Array.isArray(p.order) ? p.order : [],
      pinned: Array.isArray(p.pinned) ? p.pinned : [],
      wide: Array.isArray(p.wide) ? p.wide : [],
      viewMode: p.viewMode === "table" || p.viewMode === "tiles" ? p.viewMode : "grid",
      timeWindow: p.timeWindow === 30 || p.timeWindow === 300 ? p.timeWindow : 60,
    };
  } catch {
    return { order: [], pinned: [], wide: [], viewMode: "grid", timeWindow: 60 };
  }
}

function getLatencyColor(latency: number | null, status: MonitorTargetState["status"]): string {
  if (status === "paused") return "#64748b";
  if (status === "offline" || latency === null) return "#f43f5e";
  if (latency < 40) return "#10b981";
  if (latency <= 100) return "#f59e0b";
  return "#f43f5e";
}

function getStatusBadge(status: MonitorTargetState["status"]) {
  switch (status) {
    case "online":
      return {
        label: "ONLINE",
        dot: "bg-emerald-400",
        ping: "bg-emerald-400",
        badge: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
      };
    case "degraded":
      return {
        label: "DEGRADADO",
        dot: "bg-amber-400",
        ping: "bg-amber-400",
        badge: "border-amber-500/30 bg-amber-500/10 text-amber-300",
      };
    case "offline":
      return {
        label: "OFFLINE",
        dot: "bg-rose-500",
        ping: "bg-rose-500",
        badge: "border-rose-500/30 bg-rose-500/10 text-rose-300",
      };
    case "paused":
      return {
        label: "PAUSADO",
        dot: "bg-slate-500",
        ping: "",
        badge: "border-slate-700 bg-slate-800/70 text-slate-400",
      };
    default:
      return {
        label: "INICIANDO",
        dot: "bg-cyan-400",
        ping: "bg-cyan-400",
        badge: "border-cyan-500/30 bg-cyan-500/10 text-cyan-300",
      };
  }
}

function getGamerBadgeClass(grade?: string) {
  if (grade === "S" || grade === "A") return "border-emerald-500/40 bg-emerald-500/15 text-emerald-300";
  if (grade === "B") return "border-cyan-500/40 bg-cyan-500/15 text-cyan-300";
  if (grade === "C") return "border-amber-500/40 bg-amber-500/15 text-amber-300";
  if (grade === "D") return "border-rose-500/40 bg-rose-500/15 text-rose-300";
  return "border-slate-800 bg-slate-900 text-slate-500";
}

/** Mini Sparkline SVG ultra-leve para a Tabela NOC (60 FPS com 50+ alvos) */
const InlineSparkline: React.FC<{ history: PingPoint[]; color: string }> = React.memo(
  ({ history, color }) => {
    const pts = history.slice(-30);
    const valid = pts.map((p) => p.latency_ms).filter((v): v is number => v !== null);
    if (valid.length < 2) return <span className="text-slate-600">—</span>;
    const maxV = Math.max(10, ...valid);
    const w = 90;
    const h = 22;
    const path = pts
      .map((p, idx) => {
        if (p.latency_ms === null) return null;
        const x = (idx / Math.max(1, pts.length - 1)) * w;
        const y = h - Math.max(2, (p.latency_ms / maxV) * (h - 4));
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .filter(Boolean)
      .join(" ");

    return (
      <svg width={w} height={h} className="overflow-visible inline-block">
        <polyline fill="none" stroke={color} strokeWidth="1.6" points={path} />
      </svg>
    );
  }
);
InlineSparkline.displayName = "InlineSparkline";

interface TargetCardProps {
  item: MonitorTargetState;
  timeWindow: TimeWindow;
  isPinned: boolean;
  isWide: boolean;
  isDropTarget: boolean;
  onDragStart: (id: string) => void;
  onDragOver: (e: React.DragEvent, id: string) => void;
  onDrop: (id: string) => void;
  onDragEnd: () => void;
  onTogglePin: (id: string) => void;
  onToggleWide: (id: string) => void;
  onFocus: (item: MonitorTargetState) => void;
  onQuickDiagnose: (target: string) => void;
  onToggle: (id: string) => void;
  onClear: (id: string) => void;
  onRemove: (id: string, target: string) => void;
}

const MonitorTargetCard = React.memo<TargetCardProps>(
  ({
    item,
    timeWindow,
    isPinned,
    isWide,
    isDropTarget,
    onDragStart,
    onDragOver,
    onDrop,
    onDragEnd,
    onTogglePin,
    onToggleWide,
    onFocus,
    onQuickDiagnose,
    onToggle,
    onClear,
    onRemove,
  }) => {
    const badge = getStatusBadge(item.status);
    const lineColor = getLatencyColor(item.current_ms, item.status);
    const chartData = useMemo(
      () =>
        item.history.slice(-timeWindow).map((pt, idx) => ({
          idx,
          timestamp: pt.timestamp,
          latency: pt.ok ? pt.latency_ms : null,
          ok: pt.ok,
        })),
      [item.history, timeWindow]
    );

    const protoTag =
      item.protocol === "tcp"
        ? `TCP:${item.port || 443}`
        : item.protocol === "http"
          ? `HTTP${item.http_status_code ? ` ${item.http_status_code}` : ""}`
          : "ICMP";

    return (
      <div
        draggable
        onDragStart={() => onDragStart(item.id)}
        onDragOver={(e) => onDragOver(e, item.id)}
        onDrop={() => onDrop(item.id)}
        onDragEnd={onDragEnd}
        className={`noc-card rounded-2xl p-4 sm:p-5 transition ${
          isWide ? "xl:col-span-2" : ""
        } ${
          isDropTarget
            ? "ring-2 ring-cyan-400 border-cyan-400/70 scale-[1.005]"
            : isPinned
              ? "border-cyan-500/40"
              : "hover:border-slate-700"
        }`}
      >
        {/* Header Arrastável */}
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className="cursor-grab active:cursor-grabbing text-slate-600 hover:text-slate-300"
              title="Arraste para reordenar"
            >
              <GripVertical className="h-4 w-4" />
            </span>
            <div className="relative flex h-3.5 w-3.5 shrink-0 items-center justify-center">
              {badge.ping && (
                <span
                  className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-60 ${badge.ping}`}
                />
              )}
              <span className={`relative inline-flex h-2.5 w-2.5 rounded-full ${badge.dot}`} />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <h3 className="text-sm font-semibold text-slate-100 truncate">{item.label}</h3>
                <span
                  className={`rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold tracking-wider ${badge.badge}`}
                >
                  {badge.label}
                </span>
                <span className="rounded-md border border-white/10 bg-black/40 px-1.5 py-0.5 font-mono text-[10px] noc-accent-text">
                  {protoTag}
                </span>
                <span className="rounded-md border border-slate-800 bg-slate-950 px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
                  {item.group_name || "Core"} • {item.interval_seconds || 1}s
                </span>
              </div>
              <p className="font-mono text-xs text-slate-400">{item.target}</p>
            </div>
          </div>

          {/* Ações do Card (Pin, 1x/2x, Foco, Diagnóstico, Pausar, Limpar, Remover) */}
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => onTogglePin(item.id)}
              title={isPinned ? "Desafixar do topo" : "Fixar no topo"}
              className={`rounded-lg border p-1.5 transition ${
                isPinned
                  ? "border-cyan-500/45 bg-cyan-500/15 text-cyan-300"
                  : "border-slate-800 bg-slate-900/80 text-slate-400 hover:text-white"
              }`}
            >
              <Pin className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onToggleWide(item.id)}
              title={isWide ? "Tamanho 1x (Padrão)" : "Tamanho 2x (Expandido)"}
              className={`hidden xl:inline-flex rounded-lg border p-1.5 transition ${
                isWide
                  ? "border-cyan-500/45 bg-cyan-500/15 text-cyan-300"
                  : "border-slate-800 bg-slate-900/80 text-slate-400 hover:text-white"
              }`}
            >
              <Columns2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onFocus(item)}
              title="Expandir / Modo Foco"
              className="rounded-lg border border-slate-800 bg-slate-900/80 p-1.5 text-slate-300 hover:text-white"
            >
              <Expand className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onQuickDiagnose(item.target)}
              title="Diagnóstico Completo"
              className="rounded-lg border border-slate-800 bg-slate-900/80 p-1.5 text-cyan-400 hover:bg-cyan-500/10"
            >
              <Stethoscope className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onToggle(item.id)}
              title={item.paused ? "Retomar" : "Pausar"}
              className="rounded-lg border border-slate-800 bg-slate-900/80 p-1.5 text-slate-300 hover:text-white"
            >
              {item.paused ? (
                <Play className="h-3.5 w-3.5 text-emerald-400" />
              ) : (
                <Pause className="h-3.5 w-3.5" />
              )}
            </button>
            <button
              type="button"
              onClick={() => onClear(item.id)}
              title="Limpar histórico"
              className="rounded-lg border border-slate-800 bg-slate-900/80 p-1.5 text-slate-300 hover:text-white"
            >
              <Eraser className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onRemove(item.id, item.target)}
              title="Remover alvo"
              className="rounded-lg border border-slate-800 bg-slate-900/80 p-1.5 text-slate-400 hover:border-rose-500/40 hover:text-rose-400"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Métricas */}
        <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-7">
          <div className="rounded-xl border border-slate-800/80 bg-black/40 px-2.5 py-2">
            <div className="text-[10px] uppercase text-slate-500">Atual</div>
            <div className="mt-0.5 font-mono text-sm font-bold" style={{ color: lineColor }}>
              {item.current_ms !== null ? `${item.current_ms.toFixed(1)}ms` : "Timeout"}
            </div>
          </div>
          <div className="rounded-xl border border-slate-800/80 bg-black/40 px-2.5 py-2">
            <div className="text-[10px] uppercase text-slate-500">Mín</div>
            <div className="mt-0.5 font-mono text-sm font-semibold text-slate-200">
              {item.min_ms !== null ? `${item.min_ms.toFixed(1)}ms` : "—"}
            </div>
          </div>
          <div className="rounded-xl border border-slate-800/80 bg-black/40 px-2.5 py-2">
            <div className="text-[10px] uppercase text-slate-500">Méd</div>
            <div className="mt-0.5 font-mono text-sm font-semibold text-slate-200">
              {item.avg_ms !== null ? `${item.avg_ms.toFixed(1)}ms` : "—"}
            </div>
          </div>
          <div className="rounded-xl border border-slate-800/80 bg-black/40 px-2.5 py-2">
            <div className="text-[10px] uppercase text-slate-500">Máx</div>
            <div className="mt-0.5 font-mono text-sm font-semibold text-slate-200">
              {item.max_ms !== null ? `${item.max_ms.toFixed(1)}ms` : "—"}
            </div>
          </div>
          <div className="rounded-xl border border-slate-800/80 bg-black/40 px-2.5 py-2">
            <div className="text-[10px] uppercase text-slate-500">Jitter</div>
            <div className="mt-0.5 font-mono text-sm font-semibold text-cyan-300">
              {item.jitter_ms !== null ? `${item.jitter_ms.toFixed(1)}ms` : "—"}
            </div>
          </div>
          <div className="rounded-xl border border-slate-800/80 bg-black/40 px-2.5 py-2">
            <div className="text-[10px] uppercase text-slate-500">Perda</div>
            <div
              className={`mt-0.5 font-mono text-sm font-bold ${
                item.packet_loss_pct === 0
                  ? "text-emerald-400"
                  : item.packet_loss_pct < 15
                    ? "text-amber-400"
                    : "text-rose-400"
              }`}
            >
              {item.packet_loss_pct.toFixed(1)}%
            </div>
          </div>
          <div className="rounded-xl border border-slate-800/80 bg-black/40 px-2.5 py-2">
            <div className="text-[10px] uppercase text-slate-500">SLA</div>
            <div className="mt-0.5 font-mono text-sm font-bold text-emerald-400">
              {(item.sla_pct ?? 100).toFixed(2)}%
            </div>
          </div>
        </div>

        {/* Gráfico Ao Vivo (altura maior se 2x) */}
        <div
          className={`mt-3 w-full rounded-xl border border-slate-800/70 bg-black/50 p-2 ${
            isWide ? "h-56" : "h-36"
          }`}
        >
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={chartData} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
              <CartesianGrid stroke="#1e293b" strokeDasharray="3 3" vertical={false} />
              <XAxis
                dataKey="timestamp"
                stroke="#64748b"
                tick={{ fontSize: 10, fontFamily: "JetBrains Mono" }}
                minTickGap={24}
              />
              <YAxis
                stroke="#64748b"
                tick={{ fontSize: 10, fontFamily: "JetBrains Mono" }}
                domain={[0, "auto"]}
                unit="ms"
              />
              <ReferenceLine y={40} stroke="#10b981" strokeOpacity={0.22} strokeDasharray="4 4" />
              <ReferenceLine y={100} stroke="#f59e0b" strokeOpacity={0.22} strokeDasharray="4 4" />
              <Tooltip
                contentStyle={{
                  backgroundColor: "#050505",
                  border: "1px solid #1e293b",
                  borderRadius: "10px",
                  fontFamily: "JetBrains Mono",
                  fontSize: "12px",
                }}
              />
              <Line
                type="monotone"
                dataKey="latency"
                stroke={lineColor}
                strokeWidth={2.2}
                dot={false}
                activeDot={{ r: 4, fill: lineColor, stroke: "#000", strokeWidth: 2 }}
                isAnimationActive={false}
                connectNulls={false}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>

        {/* Rodapé: MOS + Gamer Grade + Spikes + Burst Loss */}
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-500">
          <div className="flex flex-wrap items-center gap-1.5">
            {item.gamer_grade && item.gamer_grade !== "N/A" && (
              <span
                className={`rounded-md border px-1.5 py-0.5 text-[10px] font-bold ${getGamerBadgeClass(
                  item.gamer_grade
                )}`}
              >
                GAMER {item.gamer_grade}
              </span>
            )}
            {item.mos_score !== undefined && item.mos_score !== null && (
              <span className="rounded-md border border-white/10 bg-black/40 px-1.5 py-0.5 text-[10px] text-slate-300">
                MOS {item.mos_score.toFixed(2)}
              </span>
            )}
            <span>Spikes: {item.lag_spikes ?? 0}</span>
            {item.burst_loss && (
              <span className="rounded bg-rose-500/20 px-1.5 py-0.5 text-[10px] font-bold text-rose-300">
                BURST LOSS
              </span>
            )}
          </div>
          <span>
            {item.received}/{item.sent} pkt • {item.outages_count ?? 0} queda(s)
          </span>
        </div>
      </div>
    );
  }
);
MonitorTargetCard.displayName = "MonitorTargetCard";

export const LiveMonitor: React.FC<LiveMonitorProps> = ({
  targets,
  wallboardMode = false,
  onQuickDiagnose,
  onNotify,
}) => {
  const [newTarget, setNewTarget] = useState("");
  const [newLabel, setNewLabel] = useState("");
  const [newGroup, setNewGroup] = useState("Core");
  const [newInterval, setNewInterval] = useState<number>(1);
  const [newProtocol, setNewProtocol] = useState<"icmp" | "tcp" | "http">("icmp");
  const [newPort, setNewPort] = useState<string>("443");
  const [busyAction, setBusyAction] = useState<string | null>(null);

  // Layout Modular persistido em localStorage
  const [layout, setLayout] = useState<MonitorLayoutPrefs>(() => loadLayoutPrefs());
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const [focusedTargetId, setFocusedTargetId] = useState<string | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout));
    } catch {
      // ignora
    }
  }, [layout]);

  // Filtros & Busca
  const [groupFilter, setGroupFilter] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [searchTerm, setSearchTerm] = useState("");

  // Modal Bulk Add
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkText, setBulkText] = useState("");
  const [bulkGroup, setBulkGroup] = useState("Importados");
  const [bulkInterval, setBulkInterval] = useState(2);

  // Comparador Multi-Alvo
  const [compareOpen, setCompareOpen] = useState(false);
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const compareColors = ["#22d3ee", "#10b981", "#f59e0b", "#a855f7", "#f43f5e"];

  const summary = useMemo(() => {
    const online = targets.filter((t) => t.status === "online").length;
    const degraded = targets.filter((t) => t.status === "degraded").length;
    const offline = targets.filter((t) => t.status === "offline").length;
    const avgSla =
      targets.length > 0
        ? targets.reduce((acc, t) => acc + (t.sla_pct ?? 100), 0) / targets.length
        : 100;
    return { total: targets.length, online, degraded, offline, avgSla };
  }, [targets]);

  const availableGroups = useMemo(() => {
    const set = new Set<string>(targets.map((t) => t.group_name || "Core"));
    return ["ALL", ...Array.from(set).sort()];
  }, [targets]);

  // Ordena respeitando Pin + Ordem Drag-and-Drop salva
  const orderedFilteredTargets = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const filtered = targets.filter((t) => {
      if (groupFilter !== "ALL" && (t.group_name || "Core") !== groupFilter) return false;
      if (statusFilter !== "ALL" && t.status !== statusFilter) return false;
      if (
        q &&
        !t.target.toLowerCase().includes(q) &&
        !t.label.toLowerCase().includes(q) &&
        !(t.group_name || "").toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });

    const orderMap = new Map(layout.order.map((id, idx) => [id, idx]));
    const pinSet = new Set(layout.pinned);

    return [...filtered].sort((a, b) => {
      const aPin = pinSet.has(a.id) ? 0 : 1;
      const bPin = pinSet.has(b.id) ? 0 : 1;
      if (aPin !== bPin) return aPin - bPin;
      const aOrd = orderMap.has(a.id) ? orderMap.get(a.id)! : 9999;
      const bOrd = orderMap.has(b.id) ? orderMap.get(b.id)! : 9999;
      return aOrd - bOrd;
    });
  }, [targets, groupFilter, statusFilter, searchTerm, layout.order, layout.pinned]);

  const focusedTarget = useMemo(
    () => (focusedTargetId ? targets.find((t) => t.id === focusedTargetId) || null : null),
    [targets, focusedTargetId]
  );

  // Handlers Drag-and-Drop
  const handleDragStart = useCallback((id: string) => setDraggedId(id), []);
  const handleDragOver = useCallback((e: React.DragEvent, id: string) => {
    e.preventDefault();
    setDragOverId(id);
  }, []);
  const handleDrop = useCallback(
    (targetId: string) => {
      if (!draggedId || draggedId === targetId) {
        setDraggedId(null);
        setDragOverId(null);
        return;
      }
      setLayout((prev) => {
        const currentIds = orderedFilteredTargets.map((t) => t.id);
        const fromIdx = currentIds.indexOf(draggedId);
        const toIdx = currentIds.indexOf(targetId);
        if (fromIdx === -1 || toIdx === -1) return prev;
        const nextOrder = [...currentIds];
        const [moved] = nextOrder.splice(fromIdx, 1);
        nextOrder.splice(toIdx, 0, moved);
        return { ...prev, order: nextOrder };
      });
      setDraggedId(null);
      setDragOverId(null);
    },
    [draggedId, orderedFilteredTargets]
  );
  const handleDragEnd = useCallback(() => {
    setDraggedId(null);
    setDragOverId(null);
  }, []);

  const togglePin = useCallback((id: string) => {
    setLayout((prev) => ({
      ...prev,
      pinned: prev.pinned.includes(id)
        ? prev.pinned.filter((x) => x !== id)
        : [id, ...prev.pinned],
    }));
  }, []);

  const toggleWide = useCallback((id: string) => {
    setLayout((prev) => ({
      ...prev,
      wide: prev.wide.includes(id) ? prev.wide.filter((x) => x !== id) : [...prev.wide, id],
    }));
  }, []);

  const resetLayout = () => {
    setLayout({ order: [], pinned: [], wide: [], viewMode: "grid", timeWindow: 60 });
    onNotify("info", "Layout modular do Monitor Ao Vivo restaurado.");
  };

  const handleAddTarget = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newTarget.trim();
    if (!cleaned) return;
    setBusyAction("add");
    try {
      const parsedPort =
        newProtocol === "tcp" || (newProtocol === "http" && newPort.trim())
          ? Number(newPort) || (newProtocol === "tcp" ? 443 : null)
          : null;
      await api.addTarget(
        cleaned,
        newLabel.trim() || undefined,
        newGroup,
        newInterval,
        newProtocol,
        parsedPort
      );
      setNewTarget("");
      setNewLabel("");
      onNotify(
        "success",
        `Alvo '${cleaned}' (${newProtocol.toUpperCase()}${parsedPort ? `:${parsedPort}` : ""}) adicionado.`
      );
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "Erro ao adicionar alvo.");
    } finally {
      setBusyAction(null);
    }
  };

  const handleBulkSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const lines = bulkText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) return;
    setBusyAction("bulk");
    try {
      const res = await api.addTargetsBulk(lines, bulkGroup, bulkInterval);
      setBulkText("");
      setBulkOpen(false);
      onNotify("success", `Importação em lote: ${res.added_count} alvo(s) adicionado(s).`);
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "Falha na importação em lote.");
    } finally {
      setBusyAction(null);
    }
  };

  const handleExportSla = (format: "md" | "json") => {
    const now = new Date();
    if (format === "json") {
      const blob = new Blob(
        [JSON.stringify({ generated_at: now.toISOString(), global_sla_pct: summary.avgSla, targets }, null, 2)],
        { type: "application/json" }
      );
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `netcore-sla-${now.toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } else {
      const lines = [
        "# Relatório de SLA & Estabilidade — NetCore NOC v6.0",
        "",
        `- **Data/Hora:** ${now.toLocaleString("pt-BR")}`,
        `- **SLA Médio Global:** **${summary.avgSla.toFixed(2)}%**`,
        "",
        "| Alvo | Host/IP | Proto | Status | SLA % | MOS | Gamer | Méd (ms) | Jitter | Perda % |",
        "| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |",
        ...targets.map(
          (t) =>
            `| ${t.label} | \`${t.target}\` | ${(t.protocol || "icmp").toUpperCase()} | ${t.status.toUpperCase()} | **${(t.sla_pct ?? 100).toFixed(2)}%** | ${t.mos_score ?? "—"} | ${t.gamer_grade ?? "—"} | ${t.avg_ms ?? "—"} | ${t.jitter_ms ?? "—"} | ${t.packet_loss_pct}% |`
        ),
      ];
      const blob = new Blob([lines.join("\n")], { type: "text/markdown;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `netcore-sla-${now.toISOString().slice(0, 10)}.md`;
      a.click();
      URL.revokeObjectURL(url);
    }
    onNotify("success", `Relatório de SLA (.${format}) exportado.`);
  };

  const handleToggle = useCallback(
    async (id: string) => {
      try {
        await api.toggleTarget(id);
      } catch (err) {
        onNotify("error", err instanceof Error ? err.message : "Erro ao alternar monitor.");
      }
    },
    [onNotify]
  );

  const handleClear = useCallback(
    async (id: string) => {
      try {
        await api.clearTarget(id);
      } catch (err) {
        onNotify("error", err instanceof Error ? err.message : "Erro ao limpar histórico.");
      }
    },
    [onNotify]
  );

  const handleRemove = useCallback(
    async (id: string, target: string) => {
      try {
        await api.removeTarget(id);
        onNotify("info", `Alvo '${target}' removido.`);
      } catch (err) {
        onNotify("error", err instanceof Error ? err.message : "Erro ao remover alvo.");
      }
    },
    [onNotify]
  );

  const selectedCompareTargets = useMemo(() => {
    const picked = targets.filter((t) => compareIds.includes(t.id));
    if (picked.length >= 2) return picked;
    return targets.slice(0, Math.min(3, targets.length));
  }, [targets, compareIds]);

  const compareChartData = useMemo(() => {
    if (!compareOpen || selectedCompareTargets.length === 0) return [];
    const maxLen = Math.max(
      ...selectedCompareTargets.map((t) => Math.min(layout.timeWindow, t.history.length)),
      0
    );
    const rows: Record<string, string | number | null>[] = [];
    for (let i = 0; i < maxLen; i++) {
      const row: Record<string, string | number | null> = { idx: i };
      let ts = "";
      selectedCompareTargets.forEach((t) => {
        const sliced = t.history.slice(-layout.timeWindow);
        const offset = maxLen - sliced.length;
        const pt = i >= offset ? sliced[i - offset] : undefined;
        if (pt?.timestamp) ts = pt.timestamp;
        row[t.id] = pt && pt.ok ? pt.latency_ms : null;
      });
      row.timestamp = ts || `${i}s`;
      rows.push(row);
    }
    return rows;
  }, [compareOpen, selectedCompareTargets, layout.timeWindow]);

  return (
    <div className="space-y-5">
      {/* KPIs Globais */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        <div className="noc-card rounded-xl p-3.5">
          <div className="text-[10px] uppercase tracking-wider text-slate-400">Alvos Ativos</div>
          <div className="mt-1 flex items-baseline justify-between">
            <span className="font-mono text-2xl font-bold text-slate-100">{summary.total}</span>
            <Radar className="h-4 w-4 noc-accent-text" />
          </div>
        </div>
        <div className="noc-card rounded-xl p-3.5">
          <div className="text-[10px] uppercase tracking-wider text-slate-400">Online</div>
          <div className="mt-1 flex items-baseline justify-between">
            <span className="font-mono text-2xl font-bold text-emerald-400">{summary.online}</span>
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" />
          </div>
        </div>
        <div className="noc-card rounded-xl p-3.5">
          <div className="text-[10px] uppercase tracking-wider text-slate-400">Degradados</div>
          <div className="mt-1 flex items-baseline justify-between">
            <span className="font-mono text-2xl font-bold text-amber-400">{summary.degraded}</span>
            <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />
          </div>
        </div>
        <div className="noc-card rounded-xl p-3.5">
          <div className="text-[10px] uppercase tracking-wider text-slate-400">Offline</div>
          <div className="mt-1 flex items-baseline justify-between">
            <span className="font-mono text-2xl font-bold text-rose-400">{summary.offline}</span>
            <span className="h-2.5 w-2.5 rounded-full bg-rose-500" />
          </div>
        </div>
        <div className="noc-card rounded-xl p-3.5 col-span-2 sm:col-span-1">
          <div className="text-[10px] uppercase tracking-wider text-slate-400">SLA Global</div>
          <div className="mt-1 font-mono text-2xl font-bold noc-accent-text">
            {summary.avgSla.toFixed(2)}%
          </div>
        </div>
      </div>

      {/* Formulário Multi-Protocolo + Controles de Visualização Modular */}
      {!wallboardMode && (
        <div className="noc-card noc-card-glow rounded-2xl p-4 space-y-3.5">
          <form onSubmit={handleAddTarget} className="flex flex-wrap items-center gap-2">
            <select
              value={newProtocol}
              onChange={(e) => setNewProtocol(e.target.value as "icmp" | "tcp" | "http")}
              className="rounded-xl border border-slate-700 bg-black/60 px-2.5 py-2 font-mono text-xs font-bold noc-accent-text outline-none"
              title="Protocolo de Monitoramento"
            >
              <option value="icmp">ICMP Ping</option>
              <option value="tcp">TCPing (Porta)</option>
              <option value="http">HTTP / HTTPS</option>
            </select>

            <input
              type="text"
              value={newTarget}
              onChange={(e) => setNewTarget(e.target.value)}
              placeholder={
                newProtocol === "tcp"
                  ? "Host/IP (ex: cloudflare.com)"
                  : newProtocol === "http"
                    ? "Domínio ou URL (ex: github.com)"
                    : "Host ou IP (ex: 9.9.9.9)"
              }
              className="min-w-[190px] flex-1 rounded-xl border border-slate-800 bg-black/60 px-3 py-2 font-mono text-xs text-slate-100 placeholder-slate-500 outline-none focus:border-cyan-500/60"
            />

            {newProtocol === "tcp" && (
              <input
                type="number"
                min={1}
                max={65535}
                value={newPort}
                onChange={(e) => setNewPort(e.target.value)}
                placeholder="Porta"
                className="w-24 rounded-xl border border-slate-800 bg-black/60 px-2.5 py-2 font-mono text-xs text-emerald-300 outline-none focus:border-cyan-500/60"
              />
            )}

            <input
              type="text"
              value={newLabel}
              onChange={(e) => setNewLabel(e.target.value)}
              placeholder="Apelido"
              className="w-36 rounded-xl border border-slate-800 bg-black/60 px-3 py-2 text-xs text-slate-100 placeholder-slate-500 outline-none"
            />

            <select
              value={newGroup}
              onChange={(e) => setNewGroup(e.target.value)}
              className="rounded-xl border border-slate-800 bg-black/60 px-2.5 py-2 text-xs text-slate-200"
            >
              {DEFAULT_GROUPS.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>

            <select
              value={newInterval}
              onChange={(e) => setNewInterval(Number(e.target.value))}
              className="rounded-xl border border-slate-800 bg-black/60 px-2 py-2 font-mono text-xs text-cyan-300"
            >
              <option value={1}>1s</option>
              <option value={2}>2s</option>
              <option value={5}>5s</option>
            </select>

            <button
              type="submit"
              disabled={busyAction === "add" || !newTarget.trim()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-500 px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-cyan-400 disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5" />
              Adicionar
            </button>

            <button
              type="button"
              onClick={() => setBulkOpen(true)}
              className="inline-flex items-center gap-1 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20"
            >
              <FileUp className="h-3.5 w-3.5" />
              Lote
            </button>
          </form>

          {/* Barra de Modos de Visualização, Janela 30s/60s/5min, Filtros e Ações */}
          <div className="flex flex-col gap-2.5 border-t border-white/10 pt-3 xl:flex-row xl:items-center xl:justify-between">
            <div className="flex flex-wrap items-center gap-2">
              {/* 3 Modos de Visualização */}
              <div className="inline-flex rounded-xl border border-white/10 bg-black/50 p-0.5">
                {(
                  [
                    { id: "grid", label: "Grid", icon: <LayoutGrid className="h-3.5 w-3.5" /> },
                    { id: "table", label: "Tabela NOC", icon: <Table2 className="h-3.5 w-3.5" /> },
                    { id: "tiles", label: "Mini-Tiles", icon: <Grid3X3 className="h-3.5 w-3.5" /> },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setLayout((prev) => ({ ...prev, viewMode: m.id }))}
                    className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                      layout.viewMode === m.id
                        ? "noc-nav-active"
                        : "text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    {m.icon}
                    {m.label}
                  </button>
                ))}
              </div>

              {/* Janela de Tempo: 30s / 60s / 5min */}
              <div className="inline-flex rounded-xl border border-white/10 bg-black/50 p-0.5 font-mono text-[11px]">
                {([30, 60, 300] as TimeWindow[]).map((w) => (
                  <button
                    key={w}
                    type="button"
                    onClick={() => setLayout((prev) => ({ ...prev, timeWindow: w }))}
                    className={`rounded-lg px-2 py-1 transition ${
                      layout.timeWindow === w
                        ? "noc-nav-active font-bold"
                        : "text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    {w === 300 ? "5min" : `${w}s`}
                  </button>
                ))}
              </div>

              {/* Busca + Filtros */}
              <div className="relative w-40">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Filtrar..."
                  className="w-full rounded-xl border border-slate-800 bg-black/60 py-1.5 pl-8 pr-2 text-xs text-slate-200 outline-none"
                />
              </div>
              <select
                value={groupFilter}
                onChange={(e) => setGroupFilter(e.target.value)}
                className="rounded-xl border border-slate-800 bg-black/60 px-2 py-1.5 text-xs text-slate-300"
              >
                {availableGroups.map((g) => (
                  <option key={g} value={g}>
                    {g === "ALL" ? "Grupos" : g}
                  </option>
                ))}
              </select>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="rounded-xl border border-slate-800 bg-black/60 px-2 py-1.5 text-xs text-slate-300"
              >
                <option value="ALL">Status</option>
                <option value="online">Online</option>
                <option value="degraded">Degradado</option>
                <option value="offline">Offline</option>
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setCompareOpen((v) => !v)}
                className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-[11px] font-semibold ${
                  compareOpen
                    ? "noc-nav-active"
                    : "border-cyan-500/30 bg-cyan-500/10 text-cyan-300"
                }`}
              >
                <GitCompare className="h-3.5 w-3.5" />
                Comparar
              </button>
              <button
                type="button"
                onClick={() => api.addGatewayTarget().then(() => onNotify("success", "Gateway adicionado.")).catch((e) => onNotify("error", e.message))}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-800 bg-black/50 px-2.5 py-1.5 text-[11px] text-slate-300 hover:text-white"
              >
                <Router className="h-3.5 w-3.5 noc-accent-text" />
                GW
              </button>
              <button
                type="button"
                onClick={resetLayout}
                title="Resetar ordem e tamanhos dos cards"
                className="inline-flex items-center gap-1 rounded-xl border border-slate-800 bg-black/50 px-2.5 py-1.5 text-[11px] text-slate-300 hover:text-white"
              >
                <RotateCcw className="h-3 w-3" />
                Resetar Layout
              </button>
              <button
                type="button"
                onClick={() => handleExportSla("md")}
                className="inline-flex items-center gap-1 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-300"
              >
                <Download className="h-3 w-3" />
                SLA .md
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Comparador Multi-Alvo */}
      {compareOpen && !wallboardMode && targets.length >= 2 && (
        <div className="noc-card noc-card-glow rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <GitCompare className="h-4 w-4 noc-accent-text" />
              Comparador Multi-Alvo ({layout.timeWindow === 300 ? "5min" : `${layout.timeWindow}s`})
            </h3>
            <button type="button" onClick={() => setCompareOpen(false)} className="text-slate-400 hover:text-white">
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {targets.map((t) => {
              const active = selectedCompareTargets.some((s) => s.id === t.id);
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() =>
                    setCompareIds((prev) =>
                      prev.includes(t.id)
                        ? prev.filter((x) => x !== t.id)
                        : prev.length < 5
                          ? [...prev, t.id]
                          : prev
                    )
                  }
                  className={`rounded-lg border px-2.5 py-1 font-mono text-[11px] ${
                    active ? "noc-nav-active" : "border-slate-800 bg-black/50 text-slate-400"
                  }`}
                >
                  {t.label}
                </button>
              );
            })}
          </div>
          <div className="h-60 w-full rounded-xl border border-slate-800 bg-black/50 p-2">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={compareChartData} margin={{ top: 8, right: 16, left: -12, bottom: 0 }}>
                <CartesianGrid stroke="#1e293b" strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="timestamp" stroke="#64748b" tick={{ fontSize: 10, fontFamily: "JetBrains Mono" }} />
                <YAxis stroke="#64748b" tick={{ fontSize: 10, fontFamily: "JetBrains Mono" }} unit="ms" />
                <Tooltip contentStyle={{ backgroundColor: "#050505", border: "1px solid #1e293b", borderRadius: "10px", fontFamily: "JetBrains Mono", fontSize: "12px" }} />
                <Legend wrapperStyle={{ fontSize: "11px", fontFamily: "JetBrains Mono" }} />
                {selectedCompareTargets.map((t, idx) => (
                  <Line
                    key={t.id}
                    type="monotone"
                    dataKey={t.id}
                    name={t.label}
                    stroke={compareColors[idx % compareColors.length]}
                    strokeWidth={2}
                    dot={false}
                    isAnimationActive={false}
                  />
                ))}
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      {/* Renderização dos 3 Modos: Grid Modular | Tabela NOC | Mini-Tiles */}
      {orderedFilteredTargets.length === 0 ? (
        <div className="noc-card rounded-2xl p-12 text-center">
          <Activity className="mx-auto h-10 w-10 text-slate-600" />
          <p className="mt-3 text-sm text-slate-400">Nenhum alvo encontrado.</p>
        </div>
      ) : layout.viewMode === "table" && !wallboardMode ? (
        /* MODO 2: TABELA NOC ULTRA-COMPACTA */
        <div className="noc-card overflow-hidden rounded-2xl">
          <div className="overflow-x-auto">
            <table className="w-full text-left font-mono text-xs">
              <thead className="border-b border-white/10 bg-black/60 text-[10px] uppercase tracking-wider text-slate-400">
                <tr>
                  <th className="px-3 py-2.5">Alvo</th>
                  <th className="px-3 py-2.5">Proto</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3 py-2.5">Sparkline</th>
                  <th className="px-3 py-2.5 text-right">Atual</th>
                  <th className="px-3 py-2.5 text-right">Méd</th>
                  <th className="px-3 py-2.5 text-right">Jitter</th>
                  <th className="px-3 py-2.5 text-right">Perda</th>
                  <th className="px-3 py-2.5 text-right">MOS</th>
                  <th className="px-3 py-2.5 text-center">Gamer</th>
                  <th className="px-3 py-2.5 text-right">SLA</th>
                  <th className="px-3 py-2.5 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {orderedFilteredTargets.map((item) => {
                  const badge = getStatusBadge(item.status);
                  const color = getLatencyColor(item.current_ms, item.status);
                  return (
                    <tr key={item.id} className="hover:bg-white/5">
                      <td className="px-3 py-2">
                        <div className="font-sans font-semibold text-slate-100">{item.label}</div>
                        <div className="text-[10px] text-slate-500">{item.target}</div>
                      </td>
                      <td className="px-3 py-2 text-[10px] noc-accent-text">
                        {item.protocol === "tcp"
                          ? `TCP:${item.port}`
                          : (item.protocol || "icmp").toUpperCase()}
                      </td>
                      <td className="px-3 py-2">
                        <span className={`rounded-full border px-2 py-0.5 text-[9px] font-bold ${badge.badge}`}>
                          {badge.label}
                        </span>
                      </td>
                      <td className="px-3 py-2">
                        <InlineSparkline history={item.history} color={color} />
                      </td>
                      <td className="px-3 py-2 text-right font-bold" style={{ color }}>
                        {item.current_ms !== null ? `${item.current_ms.toFixed(1)}ms` : "—"}
                      </td>
                      <td className="px-3 py-2 text-right text-slate-300">
                        {item.avg_ms !== null ? `${item.avg_ms.toFixed(1)}ms` : "—"}
                      </td>
                      <td className="px-3 py-2 text-right text-cyan-300">
                        {item.jitter_ms !== null ? `${item.jitter_ms.toFixed(1)}ms` : "—"}
                      </td>
                      <td className="px-3 py-2 text-right text-slate-300">
                        {item.packet_loss_pct.toFixed(1)}%
                      </td>
                      <td className="px-3 py-2 text-right text-emerald-400">
                        {item.mos_score !== null && item.mos_score !== undefined
                          ? item.mos_score.toFixed(2)
                          : "—"}
                      </td>
                      <td className="px-3 py-2 text-center">
                        <span
                          className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${getGamerBadgeClass(
                            item.gamer_grade
                          )}`}
                        >
                          {item.gamer_grade || "—"}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-right text-emerald-400">
                        {(item.sla_pct ?? 100).toFixed(2)}%
                      </td>
                      <td className="px-3 py-2 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => setFocusedTargetId(item.id)}
                          className="rounded p-1 text-slate-400 hover:text-white"
                          title="Expandir"
                        >
                          <Expand className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemove(item.id, item.target)}
                          className="rounded p-1 text-slate-500 hover:text-rose-400"
                          title="Remover"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : layout.viewMode === "tiles" && !wallboardMode ? (
        /* MODO 3: MINI-TILES (PAINEL DE LEDs) */
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
          {orderedFilteredTargets.map((item) => {
            const badge = getStatusBadge(item.status);
            const color = getLatencyColor(item.current_ms, item.status);
            return (
              <div
                key={item.id}
                onClick={() => setFocusedTargetId(item.id)}
                className="noc-card cursor-pointer rounded-xl p-3.5 space-y-2 hover:border-white/25 transition"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className={`h-2.5 w-2.5 rounded-full ${badge.dot}`} />
                  <span className="font-mono text-[10px] text-slate-500">
                    {(item.protocol || "icmp").toUpperCase()}
                  </span>
                </div>
                <div>
                  <div className="text-xs font-bold text-slate-100 truncate">{item.label}</div>
                  <div className="font-mono text-[10px] text-slate-500 truncate">{item.target}</div>
                </div>
                <div className="flex items-baseline justify-between">
                  <span className="font-mono text-lg font-black" style={{ color }}>
                    {item.current_ms !== null ? `${item.current_ms.toFixed(0)}ms` : "DOWN"}
                  </span>
                  <span className="font-mono text-[10px] text-slate-400">
                    {item.packet_loss_pct.toFixed(0)}%
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* MODO 1: GRID MODULAR ARRASTÁVEL (1x / 2x) */
        <div
          className={`grid grid-cols-1 gap-4 ${
            wallboardMode ? "lg:grid-cols-2 2xl:grid-cols-3" : "xl:grid-cols-2"
          }`}
        >
          {orderedFilteredTargets.map((item) => (
            <MonitorTargetCard
              key={item.id}
              item={item}
              timeWindow={layout.timeWindow}
              isPinned={layout.pinned.includes(item.id)}
              isWide={layout.wide.includes(item.id)}
              isDropTarget={dragOverId === item.id && draggedId !== item.id}
              onDragStart={handleDragStart}
              onDragOver={handleDragOver}
              onDrop={handleDrop}
              onDragEnd={handleDragEnd}
              onTogglePin={togglePin}
              onToggleWide={toggleWide}
              onFocus={(t) => setFocusedTargetId(t.id)}
              onQuickDiagnose={onQuickDiagnose}
              onToggle={handleToggle}
              onClear={handleClear}
              onRemove={handleRemove}
            />
          ))}
        </div>
      )}

      {/* Modal Modo Foco / Expandido */}
      {focusedTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-md"
          onClick={() => setFocusedTargetId(null)}
        >
          <div
            className="noc-card noc-card-glow w-full max-w-4xl rounded-2xl p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div>
                <h3 className="text-base font-bold text-white">
                  {focusedTarget.label}{" "}
                  <span className="font-mono text-xs noc-accent-text">({focusedTarget.target})</span>
                </h3>
                <p className="font-mono text-xs text-slate-400">
                  Protocolo: {(focusedTarget.protocol || "icmp").toUpperCase()}
                  {focusedTarget.port ? `:${focusedTarget.port}` : ""} • Grupo:{" "}
                  {focusedTarget.group_name} • SLA: {(focusedTarget.sla_pct ?? 100).toFixed(2)}% •
                  MOS: {focusedTarget.mos_score ?? "—"} • Nota Gamer: {focusedTarget.gamer_grade}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setFocusedTargetId(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="h-72 w-full rounded-xl border border-white/10 bg-black/60 p-3">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart
                  data={focusedTarget.history.slice(-layout.timeWindow).map((p, i) => ({
                    i,
                    timestamp: p.timestamp,
                    latency: p.ok ? p.latency_ms : null,
                  }))}
                >
                  <CartesianGrid stroke="#1e293b" strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="timestamp" stroke="#64748b" tick={{ fontSize: 11, fontFamily: "JetBrains Mono" }} />
                  <YAxis stroke="#64748b" tick={{ fontSize: 11, fontFamily: "JetBrains Mono" }} unit="ms" />
                  <Tooltip contentStyle={{ backgroundColor: "#050505", border: "1px solid #1e293b", borderRadius: "10px", fontFamily: "JetBrains Mono" }} />
                  <Line
                    type="monotone"
                    dataKey="latency"
                    stroke={getLatencyColor(focusedTarget.current_ms, focusedTarget.status)}
                    strokeWidth={2.5}
                    dot={false}
                    isAnimationActive={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>

            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5 font-mono text-xs">
              <div className="rounded-xl border border-white/10 bg-black/50 p-3">
                <div className="text-[10px] text-slate-500">LAG SPIKES</div>
                <div className="mt-1 text-base font-bold text-amber-300">
                  {focusedTarget.lag_spikes ?? 0}
                </div>
              </div>
              <div className="rounded-xl border border-white/10 bg-black/50 p-3">
                <div className="text-[10px] text-slate-500">BURST LOSS</div>
                <div className="mt-1 text-base font-bold text-rose-400">
                  {focusedTarget.burst_loss ? "SIM" : "NÃO"}
                </div>
              </div>
              <div className="rounded-xl border border-white/10 bg-black/50 p-3">
                <div className="text-[10px] text-slate-500">NOTA GAMER</div>
                <div className="mt-1 text-base font-bold text-emerald-400">
                  {focusedTarget.gamer_grade}
                </div>
              </div>
              <div className="rounded-xl border border-white/10 bg-black/50 p-3">
                <div className="text-[10px] text-slate-500">QUEDAS</div>
                <div className="mt-1 text-base font-bold text-slate-200">
                  {focusedTarget.outages_count}
                </div>
              </div>
              <div className="rounded-xl border border-white/10 bg-black/50 p-3">
                <div className="text-[10px] text-slate-500">DOWNTIME</div>
                <div className="mt-1 text-base font-bold text-slate-200">
                  {focusedTarget.downtime_seconds.toFixed(0)}s
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal Bulk Add */}
      {bulkOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
          onClick={() => setBulkOpen(false)}
        >
          <div
            className="noc-card noc-card-glow w-full max-w-lg rounded-2xl p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h3 className="text-sm font-bold text-white">Importação em Lote (Bulk Add)</h3>
              <button type="button" onClick={() => setBulkOpen(false)} className="text-slate-400 hover:text-white">
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleBulkSubmit} className="space-y-3">
              <textarea
                rows={6}
                value={bulkText}
                onChange={(e) => setBulkText(e.target.value)}
                placeholder={"1.1.1.1 | Cloudflare\n9.9.9.9 | Quad9\ngithub.com | GitHub"}
                className="w-full rounded-xl border border-slate-800 bg-black/60 p-3 font-mono text-xs text-slate-100 outline-none"
              />
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={bulkGroup}
                  onChange={(e) => setBulkGroup(e.target.value)}
                  className="rounded-xl border border-slate-800 bg-black/60 px-3 py-2 text-xs text-slate-200"
                >
                  {DEFAULT_GROUPS.map((g) => (
                    <option key={g} value={g}>
                      Grupo: {g}
                    </option>
                  ))}
                </select>
                <select
                  value={bulkInterval}
                  onChange={(e) => setBulkInterval(Number(e.target.value))}
                  className="rounded-xl border border-slate-800 bg-black/60 px-3 py-2 font-mono text-xs text-cyan-300"
                >
                  <option value={1}>1s</option>
                  <option value={2}>2s</option>
                  <option value={5}>5s</option>
                </select>
              </div>
              <button
                type="submit"
                disabled={busyAction === "bulk" || !bulkText.trim()}
                className="w-full rounded-xl bg-gradient-to-r from-cyan-500 to-emerald-500 py-2.5 text-xs font-bold text-slate-950"
              >
                Importar Todos
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
