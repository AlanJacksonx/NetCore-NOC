import React, { useState } from "react";
import {
  Activity,
  Cloud,
  Gamepad2,
  Loader2,
  Play,
  Radar,
  Route,
  ShieldAlert,
  ShieldCheck,
  Wifi,
} from "lucide-react";
import { api } from "../services/api";
import {
  CloudGamesMatrixResponse,
  PortScanResult,
  StunNatTestResult,
} from "../types/network";

interface CloudGamesViewProps {
  onAddToMonitor: (host: string, label?: string) => void;
  onMtr: (host: string) => void;
  onNotify: (type: "success" | "error" | "info", text: string) => void;
}

const GAMER_PORT_PRESETS: { name: string; host: string; ports: number[] }[] = [
  { name: "Steam / CS2", host: "steamcommunity.com", ports: [80, 443, 27015, 27036] },
  { name: "PlayStation (PSN)", host: "playstation.com", ports: [80, 443, 3478, 3479, 3480] },
  { name: "Xbox Live", host: "xbox.com", ports: [80, 443, 3074] },
  { name: "Minecraft (Java)", host: "hypixel.net", ports: [25565, 443] },
  { name: "FiveM / GTA RP", host: "cfx.re", ports: [443, 30120] },
  { name: "Assetto Corsa", host: "assettocorsa.net", ports: [80, 443, 8081, 9600] },
];

function getGradeBadge(grade?: string) {
  if (grade === "S" || grade === "A")
    return "border-emerald-500/40 bg-emerald-500/15 text-emerald-300";
  if (grade === "B") return "border-cyan-500/40 bg-cyan-500/15 text-cyan-300";
  if (grade === "C") return "border-amber-500/40 bg-amber-500/15 text-amber-300";
  return "border-rose-500/40 bg-rose-500/15 text-rose-300";
}

export const CloudGamesView: React.FC<CloudGamesViewProps> = ({
  onAddToMonitor,
  onMtr,
  onNotify,
}) => {
  // 1. STUN NAT Test
  const [natLoading, setNatLoading] = useState(false);
  const [natRes, setNatRes] = useState<StunNatTestResult | null>(null);

  // 2. Matriz Gaming & Cloud
  const [running, setRunning] = useState(false);
  const [data, setData] = useState<CloudGamesMatrixResponse | null>(null);
  const [categoryFilter, setCategoryFilter] = useState<string>("ALL");

  // 3. Verificador de Portas Gamer
  const [portPresetIdx, setPortPresetIdx] = useState(0);
  const [portHost, setPortHost] = useState(GAMER_PORT_PRESETS[0].host);
  const [portScanning, setPortScanning] = useState(false);
  const [portResult, setPortResult] = useState<PortScanResult | null>(null);

  const runNatTest = async () => {
    setNatLoading(true);
    try {
      const res = await api.runGamingNatTest();
      setNatRes(res);
      onNotify("success", `Teste STUN concluído: ${res.nat_label}`);
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "Erro ao executar teste STUN NAT.");
    } finally {
      setNatLoading(false);
    }
  };

  const runMatrix = async () => {
    setRunning(true);
    try {
      const res = await api.runCloudGamesMatrix();
      setData(res);
      onNotify(
        "success",
        `Matriz Gaming & Cloud concluída em ${(res.duration_ms / 1000).toFixed(1)}s (${res.online}/${res.total} online).`
      );
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "Erro ao executar Matriz Gaming.");
    } finally {
      setRunning(false);
    }
  };

  const runGamerPorts = async () => {
    const preset = GAMER_PORT_PRESETS[portPresetIdx];
    const target = portHost.trim() || preset.host;
    setPortScanning(true);
    try {
      const res = await api.runPorts(target, preset.ports, 1.5);
      setPortResult(res);
      onNotify(
        "info",
        `Portas ${preset.name}: ${res.open_count}/${res.total_scanned} abertas em ${target}.`
      );
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "Erro ao testar portas gamer.");
    } finally {
      setPortScanning(false);
    }
  };

  const filtered = (data?.items || []).filter(
    (item) => categoryFilter === "ALL" || item.category === categoryFilter
  );

  return (
    <div className="space-y-6">
      {/* 1. Detector Real de Tipo de NAT (STUN UDP) */}
      <section className="noc-card noc-card-glow rounded-2xl p-5 space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <Wifi className="h-5 w-5 noc-accent-text" />
              <h3 className="text-base font-bold text-white">
                Detector Real de Tipo de NAT (STUN UDP — RFC 5389)
              </h3>
            </div>
            <p className="mt-0.5 text-xs text-slate-400">
              Consulta servidores STUN públicos (Google &amp; Cloudflare) para detectar NAT Aberto,
              Moderado (Cone), Estrito (Simétrico) e CGNAT.
            </p>
          </div>
          <button
            type="button"
            onClick={runNatTest}
            disabled={natLoading}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-cyan-500 to-emerald-500 px-4 py-2.5 text-xs font-bold text-slate-950 hover:brightness-110 disabled:opacity-50 shrink-0"
          >
            {natLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
            {natLoading ? "Testando STUN UDP..." : "Testar Tipo de NAT"}
          </button>
        </div>

        {natRes && (
          <div className="space-y-3 border-t border-white/10 pt-4">
            <div className="grid grid-cols-1 gap-3 md:grid-cols-4 font-mono text-xs">
              <div className="rounded-xl border border-white/10 bg-black/50 p-3">
                <div className="text-[10px] text-slate-500">CLASSIFICAÇÃO NAT</div>
                <div
                  className={`mt-1 font-sans text-sm font-bold flex items-center gap-1.5 ${
                    natRes.nat_type === "open"
                      ? "text-emerald-400"
                      : natRes.nat_type === "moderate"
                        ? "text-cyan-300"
                        : "text-amber-400"
                  }`}
                >
                  {natRes.nat_type === "open" || natRes.nat_type === "moderate" ? (
                    <ShieldCheck className="h-4 w-4 shrink-0" />
                  ) : (
                    <ShieldAlert className="h-4 w-4 shrink-0" />
                  )}
                  {natRes.nat_label}
                </div>
              </div>
              <div className="rounded-xl border border-white/10 bg-black/50 p-3">
                <div className="text-[10px] text-slate-500">IP PÚBLICO MAPEADO</div>
                <div className="mt-1 text-sm font-bold noc-accent-text">
                  {natRes.mapped_ip || "—"}
                </div>
              </div>
              <div className="rounded-xl border border-white/10 bg-black/50 p-3">
                <div className="text-[10px] text-slate-500">PORTA EXTERNA : LOCAL</div>
                <div className="mt-1 text-sm font-bold text-slate-200">
                  {natRes.mapped_port ?? "—"} : {natRes.local_port}
                </div>
              </div>
              <div className="rounded-xl border border-white/10 bg-black/50 p-3">
                <div className="text-[10px] text-slate-500">CGNAT</div>
                <div
                  className={`mt-1 text-sm font-bold ${
                    natRes.cgnat_suspected ? "text-amber-400" : "text-emerald-400"
                  }`}
                >
                  {natRes.cgnat_suspected ? "DETECTADO" : "NÃO DETECTADO"}
                </div>
              </div>
            </div>

            <p className="rounded-xl border border-white/10 bg-black/40 p-3 text-xs leading-relaxed text-slate-300">
              {natRes.gaming_impact}
            </p>
          </div>
        )}
      </section>

      {/* 2. Matriz Gaming & Cloud Pro */}
      <section className="space-y-4">
        <div className="noc-card rounded-2xl p-5 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <Gamepad2 className="h-5 w-5 noc-accent-text" />
              <h3 className="text-base font-bold text-white">
                Matriz Competitiva — FPS, Consoles &amp; Cloud BR
              </h3>
            </div>
            <p className="mt-1 text-xs text-slate-400">
              Mede latência, jitter, Lag Spikes, Burst Loss e Nota Gamer (S–D) em 12 servidores
              simultâneos.
            </p>
          </div>
          <button
            type="button"
            onClick={runMatrix}
            disabled={running}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-cyan-500 to-emerald-500 px-5 py-2.5 text-xs font-bold text-slate-950 hover:brightness-110 disabled:opacity-50 shrink-0"
          >
            {running ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
            {running ? "Testando 12 Servidores..." : "Testar Todos (1 Clique)"}
          </button>
        </div>

        {data && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {["ALL", "FPS / Competitivo", "Consoles & Plataformas", "Cloud BR"].map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategoryFilter(cat)}
                  className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                    categoryFilter === cat
                      ? "noc-nav-active"
                      : "border-white/10 bg-black/40 text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {cat === "ALL" ? `Todos (${data.total})` : cat}
                </button>
              ))}
            </div>
            <span className="font-mono text-xs text-slate-400">
              Online: <strong className="text-emerald-400">{data.online}/{data.total}</strong> •{" "}
              {(data.duration_ms / 1000).toFixed(1)}s
            </span>
          </div>
        )}

        {!data ? (
          <div className="noc-card rounded-2xl p-10 text-center space-y-2">
            <Cloud className="mx-auto h-9 w-9 text-slate-600" />
            <p className="text-xs text-slate-400">
              Clique em &quot;Testar Todos (1 Clique)&quot; para classificar suas rotas de jogos e
              cloud.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {filtered.map((item, idx) => (
              <div key={item.name} className="noc-card rounded-2xl p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-[10px] text-slate-500">#{idx + 1}</span>
                      <h4 className="text-sm font-bold text-slate-100 truncate">{item.name}</h4>
                    </div>
                    <p className="font-mono text-[11px] text-slate-400 truncate">{item.host}</p>
                  </div>
                  <span
                    className={`shrink-0 rounded-lg border px-2 py-0.5 font-mono text-xs font-black ${getGradeBadge(
                      item.gamer_grade
                    )}`}
                  >
                    {item.gamer_grade || "—"}
                  </span>
                </div>

                <div className="flex items-baseline justify-between">
                  <div className="font-mono text-2xl font-bold text-white">
                    {item.avg_ms !== null ? `${item.avg_ms.toFixed(1)}` : "—"}
                    <span className="ml-1 text-xs font-normal text-slate-500">ms</span>
                  </div>
                  <div className="font-mono text-[11px] text-slate-400 text-right">
                    <div>Jitter: {item.jitter_ms !== null && item.jitter_ms !== undefined ? `${item.jitter_ms}ms` : "—"}</div>
                    <div>
                      Spikes: {item.lag_spikes ?? 0} • Loss: {item.loss_pct ?? 0}%
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 border-t border-white/10 pt-2.5">
                  <button
                    type="button"
                    onClick={() => onAddToMonitor(item.host, item.name)}
                    className="flex-1 inline-flex items-center justify-center gap-1 rounded-lg border border-cyan-500/30 bg-cyan-500/10 py-1.5 text-[11px] font-semibold text-cyan-300 hover:bg-cyan-500/20"
                  >
                    <Activity className="h-3 w-3" />
                    Fixar no Monitor
                  </button>
                  <button
                    type="button"
                    onClick={() => onMtr(item.host)}
                    className="flex-1 inline-flex items-center justify-center gap-1 rounded-lg border border-slate-700 bg-black/50 py-1.5 text-[11px] font-semibold text-slate-300 hover:text-white"
                  >
                    <Route className="h-3 w-3" />
                    MTR Rota
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 3. Verificador de Portas & Serviços Gamer */}
      <section className="noc-card rounded-2xl p-5 space-y-4">
        <div className="flex items-center gap-2 border-b border-white/10 pb-3">
          <Radar className="h-4 w-4 text-emerald-400" />
          <h3 className="text-sm font-bold text-slate-100">
            Verificador de Portas &amp; Serviços Gamer (TCP)
          </h3>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {GAMER_PORT_PRESETS.map((p, idx) => (
            <button
              key={p.name}
              type="button"
              onClick={() => {
                setPortPresetIdx(idx);
                setPortHost(p.host);
              }}
              className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                portPresetIdx === idx
                  ? "noc-nav-active"
                  : "border-white/10 bg-black/40 text-slate-400 hover:text-slate-200"
              }`}
            >
              {p.name}
            </button>
          ))}
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <input
            type="text"
            value={portHost}
            onChange={(e) => setPortHost(e.target.value)}
            placeholder="Host ou IP do servidor do jogo"
            className="flex-1 rounded-xl border border-slate-800 bg-black/60 px-3.5 py-2 font-mono text-xs text-cyan-300 outline-none"
          />
          <span className="font-mono text-[11px] text-slate-500">
            Portas: {GAMER_PORT_PRESETS[portPresetIdx].ports.join(", ")}
          </span>
          <button
            type="button"
            onClick={runGamerPorts}
            disabled={portScanning}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
          >
            {portScanning ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Radar className="h-3.5 w-3.5" />}
            Testar Portas
          </button>
        </div>

        {portResult && (
          <div className="flex flex-wrap gap-2">
            {portResult.ports.map((pt) => (
              <div
                key={pt.port}
                className={`rounded-xl border px-3 py-2 font-mono text-xs ${
                  pt.status === "open"
                    ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                    : "border-white/10 bg-black/50 text-slate-400"
                }`}
              >
                <strong>:{pt.port}</strong> ({pt.status.toUpperCase()})
                {pt.response_ms !== null ? ` • ${pt.response_ms}ms` : ""}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
