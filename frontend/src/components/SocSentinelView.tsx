import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Flame,
  RefreshCw,
  ShieldAlert,
  ShieldBan,
  ShieldCheck,
  Stethoscope,
  Trash2,
  UserCheck,
  UserX,
} from "lucide-react";
import {
  api,
  SocAnomaliesResponse,
  SocArpWatchResponse,
  SocAuditResponse,
} from "../services/api";

interface SocSentinelViewProps {
  onInvestigateIp: (ip: string) => void;
  onBlockIp: (ip: string) => void;
  onDefconUpdated?: (data: SocAnomaliesResponse) => void;
  onNotify: (type: "success" | "error" | "info", text: string) => void;
}

function defconColor(level: number): string {
  if (level === 1) return "#f43f5e";
  if (level === 2) return "#f97316";
  if (level === 3) return "#f59e0b";
  if (level === 4) return "#22d3ee";
  return "#10b981";
}

const RadarHud: React.FC<{ defcon: number }> = ({ defcon }) => {
  const color = defconColor(defcon);
  return (
    <div className="relative h-28 w-28 shrink-0">
      <svg viewBox="0 0 120 120" className="h-full w-full">
        <circle cx="60" cy="60" r="54" fill="rgba(0,0,0,0.65)" stroke={color} strokeOpacity="0.35" strokeWidth="1.5" />
        <circle cx="60" cy="60" r="38" fill="none" stroke={color} strokeOpacity="0.22" strokeWidth="1" />
        <circle cx="60" cy="60" r="20" fill="none" stroke={color} strokeOpacity="0.22" strokeWidth="1" />
        <line x1="60" y1="6" x2="60" y2="114" stroke={color} strokeOpacity="0.18" strokeWidth="1" />
        <line x1="6" y1="60" x2="114" y2="60" stroke={color} strokeOpacity="0.18" strokeWidth="1" />
        <g className="noc-radar-sweep">
          <path d="M 60 60 L 60 8 A 52 52 0 0 1 104 34 Z" fill={color} fillOpacity="0.22" />
          <line x1="60" y1="60" x2="60" y2="8" stroke={color} strokeWidth="2" />
        </g>
        <circle cx="60" cy="60" r="4" fill={color} />
      </svg>
      <div className="pointer-events-none absolute inset-x-0 bottom-1 text-center font-mono text-[9px] font-bold" style={{ color }}>
        DEFCON {defcon}
      </div>
    </div>
  );
};

export const SocSentinelView: React.FC<SocSentinelViewProps> = ({
  onInvestigateIp,
  onBlockIp,
  onDefconUpdated,
  onNotify,
}) => {
  const [loading, setLoading] = useState(false);
  const [arpData, setArpData] = useState<SocArpWatchResponse | null>(null);
  const [auditData, setAuditData] = useState<SocAuditResponse | null>(null);
  const [anomData, setAnomData] = useState<SocAnomaliesResponse | null>(null);
  const [sevFilter, setSevFilter] = useState<string>("all");

  const runFullSocScan = useCallback(async () => {
    setLoading(true);
    try {
      const [arp, audit] = await Promise.all([api.getSocArpWatch(), api.getSocAudit()]);
      setArpData(arp);
      setAuditData(audit);
      const anom = await api.getSocAnomalies();
      setAnomData(anom);
      onDefconUpdated?.(anom);
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "Erro ao executar varredura SOC.");
    } finally {
      setLoading(false);
    }
  }, [onDefconUpdated, onNotify]);

  useEffect(() => {
    runFullSocScan();
  }, [runFullSocScan]);

  const handleTrustDevice = async (mac: string, ip: string, vendor: string) => {
    const nickname = vendor !== "Desconhecido" ? `${vendor} (${ip})` : `Host ${ip}`;
    try {
      await api.addTrustedDevice(mac, nickname, ip, vendor);
      onNotify("success", `Dispositivo ${mac} marcado como confiável.`);
      runFullSocScan();
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "Erro ao confiar no dispositivo.");
    }
  };

  const handleUntrustDevice = async (mac: string) => {
    try {
      await api.removeTrustedDevice(mac);
      onNotify("info", `Confiança removida para ${mac}.`);
      runFullSocScan();
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "Erro ao remover confiança.");
    }
  };

  const handleClearEvents = async () => {
    try {
      await api.clearSocEvents();
      onNotify("info", "Log de eventos SOC limpo.");
      runFullSocScan();
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "Erro ao limpar eventos.");
    }
  };

  const handleExportReport = (fmt: "md" | "json") => {
    const now = new Date();
    if (fmt === "json") {
      const blob = new Blob(
        [JSON.stringify({ generated_at: now.toISOString(), defcon: anomData, audit: auditData, arp: arpData }, null, 2)],
        { type: "application/json" }
      );
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `netcore-soc-report-${now.toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } else {
      const lines = [
        "# Relatório de Segurança & SOC — NetCore NOC v7.0 Sentinel",
        "",
        `- **Data/Hora:** ${now.toLocaleString("pt-BR")}`,
        `- **Nível de Ameaça:** **${anomData?.defcon_label || "DEFCON 5"}**`,
        `- **Postura de Segurança:** **${auditData?.posture_score ?? 100}/100**`,
        `- **Gateway ARP:** \`${arpData?.gateway_ip || "—"}\` (\`${arpData?.gateway_mac || "—"}\`)`,
        `- **Dispositivos Confiáveis / Não Autorizados:** ${arpData?.trusted_count ?? 0} / ${arpData?.rogue_count ?? 0}`,
        "",
        "## Firewall & Portas de Alto Risco",
        ...(auditData?.checklist || []).map((c) => `- **[${c.severity.toUpperCase()}]** ${c.title} — ${c.action}`),
        "",
        "## Últimos Eventos & Anomalias Z-Score",
        ...(anomData?.recent_events || []).slice(0, 20).map(
          (e) => `- \`${e.created_at}\` **[${e.severity.toUpperCase()}]** ${e.title}: ${e.description}`
        ),
      ];
      const blob = new Blob([lines.join("\n")], { type: "text/markdown;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `netcore-soc-report-${now.toISOString().slice(0, 10)}.md`;
      a.click();
      URL.revokeObjectURL(url);
    }
    onNotify("success", `Relatório SOC (.${fmt}) exportado!`);
  };

  const filteredEvents = useMemo(() => {
    const list = anomData?.recent_events || [];
    if (sevFilter === "all") return list;
    return list.filter((e) => e.severity === sevFilter);
  }, [anomData, sevFilter]);

  const defcon = anomData?.defcon ?? 5;
  const dColor = defconColor(defcon);

  return (
    <div className="space-y-6">
      {/* Banner HUD Cinematográfico com Radar Scanner SVG */}
      <section className="noc-card noc-card-glow rounded-2xl p-6">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-5">
            <RadarHud defcon={defcon} />
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className="rounded-full border px-2.5 py-0.5 font-mono text-xs font-black tracking-wider"
                  style={{
                    borderColor: `${dColor}66`,
                    backgroundColor: `${dColor}20`,
                    color: dColor,
                  }}
                >
                  {anomData?.defcon_label || "DEFCON 5 — SEGURO"}
                </span>
                <span className="font-mono text-xs text-slate-400">
                  Postura:{" "}
                  <strong className="text-white">{auditData?.posture_score ?? "—"}/100</strong>
                </span>
              </div>
              <h2 className="text-lg font-bold text-white">
                Sentinel SOC — Defesa Ativa &amp; Detecção de Anomalias Z-Score
              </h2>
              <p className="text-xs text-slate-400 max-w-xl">
                {anomData?.reason ||
                  "Monitoramento contínuo de ARP Spoofing/MITM, Rogue Devices na LAN, Firewall Windows e anomalias estatísticas."}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={runFullSocScan}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-cyan-500 to-emerald-500 px-4 py-2.5 text-xs font-bold text-slate-950 hover:brightness-110 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              {loading ? "Varrendo SOC..." : "Varredura SOC Completa"}
            </button>
            <button
              type="button"
              onClick={() => handleExportReport("md")}
              className="inline-flex items-center gap-1 rounded-xl border border-white/15 bg-black/50 px-3 py-2 text-xs font-semibold text-slate-200 hover:border-cyan-400/50"
            >
              <Download className="h-3.5 w-3.5" />
              SOC .md
            </button>
            <button
              type="button"
              onClick={() => handleExportReport("json")}
              className="inline-flex items-center gap-1 rounded-xl border border-white/15 bg-black/50 px-3 py-2 text-xs font-semibold text-slate-200 hover:border-cyan-400/50"
            >
              <Download className="h-3.5 w-3.5" />
              .json
            </button>
          </div>
        </div>
      </section>

      {/* Grid Principal: ARP/MITM + Rogue Guard | Auditoria Firewall & Superfície */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        {/* A + B. ARP Spoofing / MITM & Rogue Device Guard */}
        <section className="noc-card rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-white/10 pb-3">
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 noc-accent-text" />
              <h3 className="text-sm font-bold text-slate-100">
                ARP Spoofing / MITM &amp; Rogue Device Guard
              </h3>
            </div>
            <span className="font-mono text-[11px] text-slate-400">
              GW: <strong className="noc-accent-text">{arpData?.gateway_ip || "—"}</strong>{" "}
              ({arpData?.gateway_mac || "—"})
            </span>
          </div>

          {arpData?.gateway_spoofed && (
            <div className="rounded-xl border border-rose-500/50 bg-rose-950/40 p-3 text-xs text-rose-200">
              <strong>ALERTA CRÍTICO DE MITM:</strong> O MAC do Gateway Padrão mudou subitamente!
            </div>
          )}

          {arpData && arpData.duplicate_macs.length > 0 && (
            <div className="rounded-xl border border-amber-500/50 bg-amber-950/30 p-3 text-xs text-amber-200">
              <strong>MAC Duplicado na LAN:</strong>{" "}
              {arpData.duplicate_macs.map((d) => `${d.mac} (${d.ips.join(", ")})`).join(" | ")}
            </div>
          )}

          <div className="max-h-80 overflow-auto rounded-xl border border-white/10">
            <table className="w-full text-left font-mono text-xs">
              <thead className="sticky top-0 bg-black/80 text-[10px] uppercase text-slate-400">
                <tr>
                  <th className="px-3 py-2">IP / MAC</th>
                  <th className="px-3 py-2">Fabricante</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {(arpData?.entries || []).map((entry) => (
                  <tr key={`${entry.ip}-${entry.mac}`} className="hover:bg-white/5">
                    <td className="px-3 py-2">
                      <div className="font-semibold text-cyan-300">
                        {entry.ip}
                        {entry.is_gateway && (
                          <span className="ml-1.5 rounded bg-cyan-500/20 px-1 py-0.5 text-[9px]">
                            GW
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] text-slate-500">{entry.mac}</div>
                    </td>
                    <td className="px-3 py-2 font-sans text-slate-300">
                      {entry.nickname || entry.vendor}
                    </td>
                    <td className="px-3 py-2">
                      {entry.trusted ? (
                        <span className="rounded-full border border-emerald-500/35 bg-emerald-500/15 px-2 py-0.5 text-[9px] font-bold text-emerald-300">
                          CONFIÁVEL
                        </span>
                      ) : (
                        <span className="rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[9px] font-bold text-amber-300">
                          NÃO AUTORIZADO
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        {entry.trusted ? (
                          <button
                            type="button"
                            onClick={() => handleUntrustDevice(entry.mac)}
                            title="Remover confiança"
                            className="rounded-lg border border-white/10 bg-black/50 p-1 text-slate-400 hover:text-rose-400"
                          >
                            <UserX className="h-3.5 w-3.5" />
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleTrustDevice(entry.mac, entry.ip, entry.vendor)}
                            title="Marcar como dispositivo confiável"
                            className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-2 py-1 text-[10px] font-sans font-semibold text-emerald-300 hover:bg-emerald-500/20"
                          >
                            <UserCheck className="h-3 w-3" />
                            Confiar
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onInvestigateIp(entry.ip)}
                          title="Investigar (Port Scan)"
                          className="rounded-lg border border-cyan-500/30 bg-cyan-500/10 p-1 text-cyan-300 hover:bg-cyan-500/20"
                        >
                          <Stethoscope className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* C. Auditoria de Superfície Local & Firewall do Windows */}
        <section className="noc-card rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-white/10 pb-3">
            <div className="flex items-center gap-2">
              <Flame className="h-4 w-4 text-emerald-400" />
              <h3 className="text-sm font-bold text-slate-100">
                Auditoria Local &amp; Firewall do Windows
              </h3>
            </div>
            <span className="font-mono text-xs font-bold text-emerald-400">
              Postura: {auditData?.posture_score ?? "—"}/100
            </span>
          </div>

          {/* Perfis Firewall */}
          <div className="grid grid-cols-3 gap-2">
            {(auditData?.firewall_profiles || []).map((fw) => (
              <div
                key={fw.profile}
                className={`rounded-xl border p-2.5 text-center ${
                  fw.enabled
                    ? "border-emerald-500/35 bg-emerald-950/20"
                    : "border-rose-500/45 bg-rose-950/30"
                }`}
              >
                <div className="text-[11px] font-semibold text-slate-200">{fw.profile}</div>
                <div
                  className={`mt-0.5 font-mono text-[10px] font-bold ${
                    fw.enabled ? "text-emerald-400" : "text-rose-400"
                  }`}
                >
                  {fw.enabled ? "ATIVADO" : "DESATIVADO"}
                </div>
              </div>
            ))}
          </div>

          {/* Checklist Acionável */}
          <div className="space-y-2">
            {(auditData?.checklist || []).map((c, idx) => (
              <div
                key={idx}
                className="flex items-start gap-2.5 rounded-xl border border-white/10 bg-black/40 p-3 text-xs"
              >
                {c.severity === "ok" ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                ) : (
                  <AlertTriangle
                    className={`mt-0.5 h-4 w-4 shrink-0 ${
                      c.severity === "critical" ? "text-rose-400" : "text-amber-400"
                    }`}
                  />
                )}
                <div>
                  <div className="font-semibold text-slate-100">{c.title}</div>
                  <div className="mt-0.5 text-[11px] text-slate-400">{c.action}</div>
                </div>
              </div>
            ))}
          </div>

          {/* IPs Remotos Suspeitos / Flood */}
          {auditData && auditData.suspicious_remote_ips.length > 0 && (
            <div className="space-y-2 border-t border-white/10 pt-3">
              <div className="text-[11px] font-semibold uppercase text-amber-300">
                IPs Remotos com Alto Volume de Conexões
              </div>
              {auditData.suspicious_remote_ips.map((s) => (
                <div
                  key={s.ip}
                  className="flex items-center justify-between rounded-xl border border-amber-500/30 bg-amber-950/20 px-3 py-2 font-mono text-xs"
                >
                  <span>
                    <strong className="text-amber-300">{s.ip}</strong> ({s.connections} conexões)
                  </span>
                  <button
                    type="button"
                    onClick={() => onBlockIp(s.ip)}
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-500/15 px-2.5 py-1 text-[11px] font-sans font-semibold text-rose-200 hover:bg-rose-500/25"
                  >
                    <ShieldBan className="h-3 w-3" />
                    Bloquear IP
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Feed de Anomalias Z-Score & Eventos SOC */}
      <section className="noc-card rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
          <div className="flex flex-wrap items-center gap-2">
            <ShieldCheck className="h-4 w-4 noc-accent-text" />
            <h3 className="text-sm font-bold text-slate-100">
              Feed de Anomalias Z-Score &amp; Eventos SOC
            </h3>
            {["all", "critical", "high", "medium", "info"].map((sev) => (
              <button
                key={sev}
                type="button"
                onClick={() => setSevFilter(sev)}
                className={`rounded-lg border px-2 py-0.5 font-mono text-[10px] uppercase ${
                  sevFilter === sev
                    ? "noc-nav-active font-bold"
                    : "border-white/10 bg-black/40 text-slate-400"
                }`}
              >
                {sev === "all" ? "Todos" : sev}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={handleClearEvents}
            className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-black/50 px-2.5 py-1 text-xs text-slate-400 hover:text-rose-300"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Limpar Log
          </button>
        </div>

        {filteredEvents.length === 0 ? (
          <div className="py-8 text-center text-xs text-slate-500">
            Nenhum evento de segurança ou anomalia estatística Z-Score registrado para este filtro.
          </div>
        ) : (
          <div className="space-y-2 max-h-80 overflow-y-auto">
            {filteredEvents.map((ev) => (
              <div
                key={ev.id}
                className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between rounded-xl border border-white/10 bg-black/40 px-3.5 py-2.5 text-xs"
              >
                <div className="space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`rounded-full px-2 py-0.5 font-mono text-[9px] font-bold uppercase ${
                        ev.severity === "critical"
                          ? "bg-rose-500/20 text-rose-300"
                          : ev.severity === "high"
                            ? "bg-orange-500/20 text-orange-300"
                            : ev.severity === "medium"
                              ? "bg-amber-500/20 text-amber-300"
                              : "bg-cyan-500/20 text-cyan-300"
                      }`}
                    >
                      {ev.severity}
                    </span>
                    <span className="font-semibold text-slate-100">{ev.title}</span>
                    {ev.z_score !== null && (
                      <span className="font-mono text-[10px] text-amber-300">
                        Z={ev.z_score}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-400">{ev.description}</p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {ev.source_ip && (
                    <button
                      type="button"
                      onClick={() => onBlockIp(ev.source_ip!)}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-500/35 bg-rose-500/15 px-2 py-1 text-[10px] font-semibold text-rose-200 hover:bg-rose-500/25"
                    >
                      <ShieldBan className="h-3 w-3" />
                      Bloquear IP
                    </button>
                  )}
                  <span className="font-mono text-[10px] text-slate-500">
                    {new Date(ev.created_at).toLocaleTimeString("pt-BR")}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
