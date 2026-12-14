import React, { useEffect, useMemo, useState } from "react";
import {
  Activity,
  Globe,
  Laptop,
  Maximize,
  RefreshCw,
  Route,
  Router,
  Server,
  Stethoscope,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { api } from "../services/api";
import { LanDevice, LanInterfacesResponse, MonitorTargetState } from "../types/network";

interface TopologyViewProps {
  monitorTargets: MonitorTargetState[];
  lanDevices: LanDevice[];
  onDiagnose: (target: string) => void;
  onMtr: (target: string) => void;
  onAddToMonitor: (target: string, label?: string) => void;
}

interface TopoNode {
  id: string;
  label: string;
  sublabel: string;
  kind: "pc" | "gateway" | "internet" | "lan" | "target";
  x: number;
  y: number;
  status: "online" | "degraded" | "offline" | "neutral";
  latencyMs?: number | null;
  ip?: string;
  meta?: Record<string, string>;
}

interface TopoEdge {
  from: string;
  to: string;
  color: string;
  label?: string;
}

function statusToColor(status: TopoNode["status"], latencyMs?: number | null): string {
  if (status === "offline") return "#f43f5e";
  if (status === "degraded") return "#f59e0b";
  if (latencyMs !== undefined && latencyMs !== null) {
    if (latencyMs < 40) return "#10b981";
    if (latencyMs <= 100) return "#f59e0b";
    return "#f43f5e";
  }
  if (status === "online") return "#10b981";
  return "#38bdf8";
}

export const TopologyView: React.FC<TopologyViewProps> = ({
  monitorTargets,
  lanDevices,
  onDiagnose,
  onMtr,
  onAddToMonitor,
}) => {
  const [lanInfo, setLanInfo] = useState<LanInterfacesResponse | null>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const [dragStart, setDragStart] = useState({ x: 0, y: 0 });
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const loadLan = () => {
    api
      .getLanInterfaces()
      .then((res) => setLanInfo(res))
      .catch(() => {});
  };

  useEffect(() => {
    loadLan();
  }, []);

  const { nodes, edges } = useMemo(() => {
    const primaryIface =
      lanInfo?.interfaces.find((i) => i.active && i.gateway) ||
      lanInfo?.interfaces.find((i) => i.active && i.ipv4);

    const localIp = primaryIface?.ipv4 || lanInfo?.public_info.local_ipv4 || "127.0.0.1";
    const gatewayIp = primaryIface?.gateway || "Gateway Local";
    const publicIp = lanInfo?.public_info.public_ipv4 || "WAN Pública";

    const list: TopoNode[] = [
      {
        id: "pc",
        label: "Este PC (NOC)",
        sublabel: localIp,
        kind: "pc",
        x: 160,
        y: 260,
        status: "online",
        ip: localIp,
        meta: {
          Interface: primaryIface?.name || "Ativa",
          CIDR: primaryIface?.cidr || "—",
          MAC: primaryIface?.mac || "—",
        },
      },
      {
        id: "gateway",
        label: "Gateway Padrão",
        sublabel: gatewayIp,
        kind: "gateway",
        x: 410,
        y: 260,
        status: "online",
        ip: primaryIface?.gateway || undefined,
        meta: {
          Tipo: "Roteador / Gateway LAN",
          NAT: lanInfo?.public_info.nat_status || "unknown",
        },
      },
      {
        id: "internet",
        label: "Internet / WAN",
        sublabel: publicIp,
        kind: "internet",
        x: 650,
        y: 260,
        status: lanInfo?.public_info.public_ipv4 ? "online" : "degraded",
        ip: lanInfo?.public_info.public_ipv4 || undefined,
        meta: {
          "IP Público IPv4": lanInfo?.public_info.public_ipv4 || "—",
          "IP Público IPv6": lanInfo?.public_info.public_ipv6 || "Apenas IPv4",
          "Dual-Stack": lanInfo?.public_info.dual_stack ? "Sim" : "Não",
        },
      },
    ];

    const edgeList: TopoEdge[] = [
      { from: "pc", to: "gateway", color: "#10b981", label: "LAN" },
      { from: "gateway", to: "internet", color: "#22d3ee", label: "WAN" },
    ];

    // Dispositivos da LAN (até 6 nós ao redor do Gateway)
    const filteredLan = lanDevices
      .filter((d) => !d.is_local && !d.is_gateway)
      .slice(0, 6);
    filteredLan.forEach((dev, idx) => {
      const spreadX = 240 + idx * 72;
      const yPos = idx % 2 === 0 ? 90 : 430;
      const id = `lan-${dev.ip}`;
      list.push({
        id,
        label: dev.hostname || dev.vendor,
        sublabel: dev.ip,
        kind: "lan",
        x: spreadX,
        y: yPos,
        status: "online",
        latencyMs: dev.latency_ms,
        ip: dev.ip,
        meta: {
          MAC: dev.mac || "—",
          Fabricante: dev.vendor,
          Latência: dev.latency_ms !== null ? `${dev.latency_ms.toFixed(1)} ms` : "ARP",
        },
      });
      edgeList.push({
        from: "gateway",
        to: id,
        color: statusToColor("online", dev.latency_ms),
        label: dev.latency_ms !== null ? `${dev.latency_ms.toFixed(0)}ms` : undefined,
      });
    });

    // Alvos do Monitor Ao Vivo conectados à Internet
    const targetsToShow = monitorTargets.slice(0, 6);
    const stepY = targetsToShow.length > 1 ? 360 / (targetsToShow.length - 1) : 0;
    targetsToShow.forEach((t, idx) => {
      const yPos = targetsToShow.length === 1 ? 260 : 80 + idx * stepY;
      const id = `target-${t.id}`;
      const st: TopoNode["status"] =
        t.status === "offline"
          ? "offline"
          : t.status === "degraded"
            ? "degraded"
            : t.status === "online"
              ? "online"
              : "neutral";
      list.push({
        id,
        label: t.label,
        sublabel: t.target,
        kind: "target",
        x: 910,
        y: yPos,
        status: st,
        latencyMs: t.current_ms,
        ip: t.target,
        meta: {
          Status: t.status.toUpperCase(),
          "Latência Atual": t.current_ms !== null ? `${t.current_ms.toFixed(1)} ms` : "Timeout",
          "Latência Média": t.avg_ms !== null ? `${t.avg_ms.toFixed(1)} ms` : "—",
          Jitter: t.jitter_ms !== null ? `${t.jitter_ms.toFixed(1)} ms` : "—",
          Perda: `${t.packet_loss_pct.toFixed(1)}%`,
        },
      });
      edgeList.push({
        from: "internet",
        to: id,
        color: statusToColor(st, t.current_ms),
        label: t.current_ms !== null ? `${t.current_ms.toFixed(0)}ms` : t.status === "offline" ? "DOWN" : undefined,
      });
    });

    return { nodes: list, edges: edgeList };
  }, [lanInfo, lanDevices, monitorTargets]);

  const nodeMap = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);
  const selectedNode = selectedId ? nodeMap.get(selectedId) || null : null;

  return (
    <div className="grid grid-cols-1 gap-5 xl:grid-cols-4">
      {/* Canvas SVG Interativo */}
      <div className="xl:col-span-3 noc-card noc-card-glow rounded-2xl p-4 flex flex-col">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 pb-3 mb-3">
          <div>
            <h3 className="text-sm font-bold text-slate-100">
              Mapa de Topologia em Tempo Real (Arraste &amp; Zoom)
            </h3>
            <p className="text-xs text-slate-500">
              Clique em qualquer nó para inspecionar métricas ou disparar ações rápidas.
              {lanDevices.length === 0 && " (Execute o Scanner LAN para popular dispositivos locais)"}
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(1.8, +(z + 0.15).toFixed(2)))}
              className="rounded-lg border border-slate-700 bg-slate-900 p-1.5 text-slate-300 hover:text-white"
              title="Aumentar zoom"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.6, +(z - 0.15).toFixed(2)))}
              className="rounded-lg border border-slate-700 bg-slate-900 p-1.5 text-slate-300 hover:text-white"
              title="Reduzir zoom"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setZoom(1);
                setPan({ x: 0, y: 0 });
              }}
              className="rounded-lg border border-slate-700 bg-slate-900 p-1.5 text-slate-300 hover:text-white"
              title="Resetar visualização"
            >
              <Maximize className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={loadLan}
              className="rounded-lg border border-slate-700 bg-slate-900 p-1.5 text-cyan-300 hover:border-cyan-500/40"
              title="Atualizar dados da rede"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <div
          className="relative h-[520px] w-full overflow-hidden rounded-xl border border-slate-800/80 bg-slate-950/80 cursor-grab active:cursor-grabbing select-none"
          onMouseDown={(e) => {
            setDragging(true);
            setDragStart({ x: e.clientX - pan.x, y: e.clientY - pan.y });
          }}
          onMouseMove={(e) => {
            if (!dragging) return;
            setPan({ x: e.clientX - dragStart.x, y: e.clientY - dragStart.y });
          }}
          onMouseUp={() => setDragging(false)}
          onMouseLeave={() => setDragging(false)}
        >
          <svg viewBox="0 0 1080 520" className="h-full w-full">
            <g transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}>
              {/* Conexões animadas */}
              {edges.map((edge, idx) => {
                const a = nodeMap.get(edge.from);
                const b = nodeMap.get(edge.to);
                if (!a || !b) return null;
                const midX = (a.x + b.x) / 2;
                const midY = (a.y + b.y) / 2;
                return (
                  <g key={idx}>
                    <line
                      x1={a.x}
                      y1={a.y}
                      x2={b.x}
                      y2={b.y}
                      stroke={edge.color}
                      strokeOpacity={0.25}
                      strokeWidth={3}
                    />
                    <line
                      x1={a.x}
                      y1={a.y}
                      x2={b.x}
                      y2={b.y}
                      stroke={edge.color}
                      strokeWidth={2}
                      className="noc-flow-line"
                    />
                    {edge.label && (
                      <g transform={`translate(${midX}, ${midY - 8})`}>
                        <rect
                          x={-26}
                          y={-10}
                          width={52}
                          height={16}
                          rx={6}
                          fill="#09090b"
                          stroke={edge.color}
                          strokeOpacity={0.5}
                        />
                        <text
                          textAnchor="middle"
                          y={2}
                          className="fill-slate-200 font-mono text-[9px] font-bold"
                        >
                          {edge.label}
                        </text>
                      </g>
                    )}
                  </g>
                );
              })}

              {/* Nós */}
              {nodes.map((node) => {
                const color = statusToColor(node.status, node.latencyMs);
                const isSelected = selectedId === node.id;
                const radius = node.kind === "gateway" || node.kind === "internet" ? 28 : 24;
                return (
                  <g
                    key={node.id}
                    transform={`translate(${node.x}, ${node.y})`}
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedId(node.id);
                    }}
                    className="cursor-pointer"
                  >
                    {isSelected && (
                      <circle
                        r={radius + 9}
                        fill="none"
                        stroke={color}
                        strokeWidth={2}
                        strokeDasharray="4 4"
                      />
                    )}
                    <circle
                      r={radius}
                      fill="#0b1120"
                      stroke={color}
                      strokeWidth={2.5}
                      style={{ filter: `drop-shadow(0 0 10px ${color}55)` }}
                    />
                    <text
                      textAnchor="middle"
                      y={4}
                      className="fill-white font-mono text-[10px] font-bold"
                    >
                      {node.kind === "pc"
                        ? "PC"
                        : node.kind === "gateway"
                          ? "GW"
                          : node.kind === "internet"
                            ? "WAN"
                            : node.kind === "lan"
                              ? "LAN"
                              : "SRV"}
                    </text>
                    <text
                      textAnchor="middle"
                      y={radius + 15}
                      className="fill-slate-100 text-[11px] font-semibold"
                    >
                      {node.label.slice(0, 18)}
                    </text>
                    <text
                      textAnchor="middle"
                      y={radius + 28}
                      className="fill-slate-400 font-mono text-[10px]"
                    >
                      {node.sublabel}
                    </text>
                  </g>
                );
              })}
            </g>
          </svg>
        </div>
      </div>

      {/* Painel Lateral de Detalhes do Nó */}
      <div className="noc-card rounded-2xl p-5 flex flex-col justify-between">
        {!selectedNode ? (
          <div className="my-auto text-center space-y-2 py-10">
            <Globe className="mx-auto h-10 w-10 text-slate-600" />
            <h4 className="text-sm font-semibold text-slate-200">Inspeção de Nó</h4>
            <p className="text-xs text-slate-500">
              Clique em um nó do mapa (PC, Gateway, Dispositivo LAN ou Alvo Externo) para ver
              métricas e disparar ações rápidas.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex items-center gap-3 border-b border-slate-800 pb-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-cyan-500/35 bg-cyan-500/10 text-cyan-300">
                {selectedNode.kind === "pc" ? (
                  <Laptop className="h-5 w-5" />
                ) : selectedNode.kind === "gateway" ? (
                  <Router className="h-5 w-5" />
                ) : selectedNode.kind === "internet" ? (
                  <Globe className="h-5 w-5" />
                ) : (
                  <Server className="h-5 w-5" />
                )}
              </div>
              <div className="min-w-0">
                <h4 className="text-sm font-bold text-white truncate">{selectedNode.label}</h4>
                <p className="font-mono text-xs text-cyan-300">{selectedNode.sublabel}</p>
              </div>
            </div>

            <div className="space-y-2">
              {Object.entries(selectedNode.meta || {}).map(([k, v]) => (
                <div
                  key={k}
                  className="flex items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/70 px-3 py-2 text-xs"
                >
                  <span className="text-slate-500">{k}</span>
                  <span className="font-mono font-semibold text-slate-200 truncate">{v}</span>
                </div>
              ))}
            </div>

            {selectedNode.ip && (
              <div className="space-y-2 pt-2 border-t border-slate-800">
                <div className="text-[10px] uppercase tracking-wider text-slate-500">
                  Ações Rápidas
                </div>
                <button
                  type="button"
                  onClick={() => onAddToMonitor(selectedNode.ip!, selectedNode.label)}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-cyan-500/35 bg-cyan-500/10 py-2 text-xs font-semibold text-cyan-300 hover:bg-cyan-500/20"
                >
                  <Activity className="h-3.5 w-3.5" />
                  Pingar no Monitor Ao Vivo
                </button>
                <button
                  type="button"
                  onClick={() => onMtr(selectedNode.ip!)}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-emerald-500/35 bg-emerald-500/10 py-2 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20"
                >
                  <Route className="h-3.5 w-3.5" />
                  Abrir no MTR Ao Vivo
                </button>
                <button
                  type="button"
                  onClick={() => onDiagnose(selectedNode.ip!)}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-900 py-2 text-xs font-semibold text-slate-200 hover:border-slate-500"
                >
                  <Stethoscope className="h-3.5 w-3.5" />
                  Diagnóstico &amp; Port Scan
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
