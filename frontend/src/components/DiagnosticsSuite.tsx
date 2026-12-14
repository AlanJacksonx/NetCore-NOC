import React, { useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  Award,
  CheckCircle2,
  ClipboardCopy,
  Download,
  FileJson,
  Globe,
  Layers,
  Loader2,
  Lock,
  Network,
  Play,
  Printer,
  Radar,
  Route,
  Save,
  Server,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  Zap,
} from "lucide-react";
import { api } from "../services/api";
import {
  DnsAuditResult,
  DnsDiagnosticResult,
  DnsHijackResult,
  DualStackResult,
  FullDiagnosticReport,
  HealthStatus,
  HttpSecurityResult,
  HttpSslResult,
  PathMtuResult,
  PortScanResult,
  QuickPingResult,
  TracerouteResult,
  WhoisGeoResult,
} from "../types/network";
import {
  downloadJsonFile,
  downloadMarkdownFile,
  generateMarkdownReport,
} from "../utils/markdownReport";

const DEFAULT_PORTS_STR = "21, 22, 23, 53, 80, 443, 3306, 3389, 5432, 8080, 8291, 8728";

type ModuleKey =
  | "ping"
  | "dns"
  | "dns_hijack"
  | "dns_audit"
  | "dual_stack"
  | "ports"
  | "whois"
  | "http_ssl"
  | "traceroute"
  | "mtu"
  | "http_security";
type ModuleStatus = "idle" | "running" | "done" | "error";

interface DiagnosticsSuiteProps {
  initialTarget?: string;
  loadedReport?: FullDiagnosticReport | null;
  onReportConsumed?: () => void;
  onNotify: (type: "success" | "error" | "info", text: string) => void;
}

function parsePorts(input: string): number[] {
  const tokens = input
    .split(/[\s,;]+/)
    .map((s) => parseInt(s.trim(), 10))
    .filter((n) => !Number.isNaN(n) && n >= 1 && n <= 65535);
  return Array.from(new Set(tokens)).sort((a, b) => a - b);
}

function computeHealth(
  ping?: QuickPingResult | null,
  httpSsl?: HttpSslResult | null,
  ports?: PortScanResult | null
): { status: HealthStatus; summary: string } {
  const issues: string[] = [];
  let severity = 0;

  if (ping) {
    if (ping.status === "offline") {
      severity = Math.max(severity, 2);
      issues.push("100% de perda de pacotes ICMP");
    } else if (ping.status === "degraded") {
      severity = Math.max(severity, 1);
      issues.push(`Latência média ${ping.avg_ms ?? "—"}ms / perda ${ping.packet_loss_pct}%`);
    }
  }

  if (httpSsl && httpSsl.status_code !== null) {
    if (httpSsl.status_code >= 500) {
      severity = Math.max(severity, 2);
      issues.push(`HTTP ${httpSsl.status_code}`);
    } else if (httpSsl.status_code >= 400) {
      severity = Math.max(severity, 1);
      issues.push(`HTTP ${httpSsl.status_code}`);
    }
    if (httpSsl.ssl && !httpSsl.ssl.valid && httpSsl.url_tested?.startsWith("https")) {
      severity = Math.max(severity, 1);
      issues.push("Alerta no certificado SSL");
    }
  }

  const status: HealthStatus = severity === 2 ? "critical" : severity === 1 ? "degraded" : "healthy";
  if (issues.length > 0) {
    return { status, summary: issues.join(" • ") };
  }

  const parts: string[] = [];
  if (ping && ping.avg_ms !== null) {
    parts.push(`Latência ${ping.avg_ms.toFixed(1)}ms (perda ${ping.packet_loss_pct}%)`);
  }
  if (ports) {
    parts.push(`${ports.open_count} porta(s) aberta(s)`);
  }
  if (httpSsl && httpSsl.status_code) {
    parts.push(`HTTP ${httpSsl.status_code}`);
  }
  return {
    status,
    summary: parts.length > 0 ? parts.join(" • ") : "Diagnóstico concluído sem anomalias",
  };
}

export const DiagnosticsSuite: React.FC<DiagnosticsSuiteProps> = ({
  initialTarget,
  loadedReport,
  onReportConsumed,
  onNotify,
}) => {
  const [target, setTarget] = useState(initialTarget || "cloudflare.com");
  const [portsInput, setPortsInput] = useState(DEFAULT_PORTS_STR);
  const [portTimeout, setPortTimeout] = useState(1.5);
  const [autoSave, setAutoSave] = useState(true);
  const [onlyOpenPorts, setOnlyOpenPorts] = useState(false);

  const [createdAt, setCreatedAt] = useState<string>(new Date().toISOString());
  const [savedId, setSavedId] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);

  const [pingRes, setPingRes] = useState<QuickPingResult | null>(null);
  const [dnsRes, setDnsRes] = useState<DnsDiagnosticResult | null>(null);
  const [portsRes, setPortsRes] = useState<PortScanResult | null>(null);
  const [whoisRes, setWhoisRes] = useState<WhoisGeoResult | null>(null);
  const [httpRes, setHttpRes] = useState<HttpSslResult | null>(null);
  const [traceRes, setTraceRes] = useState<TracerouteResult | null>(null);
  const [mtuRes, setMtuRes] = useState<PathMtuResult | null>(null);
  const [secRes, setSecRes] = useState<HttpSecurityResult | null>(null);
  const [hijackRes, setHijackRes] = useState<DnsHijackResult | null>(null);
  const [auditRes, setAuditRes] = useState<DnsAuditResult | null>(null);
  const [dualRes, setDualRes] = useState<DualStackResult | null>(null);

  const [modStatus, setModStatus] = useState<Record<ModuleKey, ModuleStatus>>({
    ping: "idle",
    dns: "idle",
    dns_hijack: "idle",
    dns_audit: "idle",
    dual_stack: "idle",
    ports: "idle",
    whois: "idle",
    http_ssl: "idle",
    traceroute: "idle",
    mtu: "idle",
    http_security: "idle",
  });

  useEffect(() => {
    if (initialTarget) {
      setTarget(initialTarget);
    }
  }, [initialTarget]);

  useEffect(() => {
    if (loadedReport) {
      setTarget(loadedReport.target);
      setCreatedAt(loadedReport.created_at);
      setSavedId(loadedReport.id ?? null);
      setPingRes(loadedReport.ping ?? null);
      setDnsRes(loadedReport.dns ?? null);
      setPortsRes(loadedReport.ports ?? null);
      setWhoisRes(loadedReport.whois ?? null);
      setHttpRes(loadedReport.http_ssl ?? null);
      setTraceRes(loadedReport.traceroute ?? null);
      setMtuRes(loadedReport.mtu ?? null);
      setSecRes(loadedReport.http_security ?? null);
      setHijackRes(loadedReport.dns_hijack ?? null);
      setAuditRes(loadedReport.dns_audit ?? null);
      setDualRes(loadedReport.dual_stack ?? null);
      setModStatus({
        ping: loadedReport.ping ? "done" : "idle",
        dns: loadedReport.dns ? "done" : "idle",
        dns_hijack: loadedReport.dns_hijack ? "done" : "idle",
        dns_audit: loadedReport.dns_audit ? "done" : "idle",
        dual_stack: loadedReport.dual_stack ? "done" : "idle",
        ports: loadedReport.ports ? "done" : "idle",
        whois: loadedReport.whois ? "done" : "idle",
        http_ssl: loadedReport.http_ssl ? "done" : "idle",
        traceroute: loadedReport.traceroute ? "done" : "idle",
        mtu: loadedReport.mtu ? "done" : "idle",
        http_security: loadedReport.http_security ? "done" : "idle",
      });
      onReportConsumed?.();
    }
  }, [loadedReport, onReportConsumed]);

  const anyRunning = Object.values(modStatus).some((s) => s === "running");
  const hasAnyResult = Boolean(
    pingRes || dnsRes || hijackRes || auditRes || dualRes || portsRes || whoisRes || httpRes || traceRes || mtuRes || secRes
  );

  const currentReport: FullDiagnosticReport | null = useMemo(() => {
    if (!hasAnyResult) return null;
    const { status, summary } = computeHealth(pingRes, httpRes, portsRes);
    return {
      id: savedId,
      target: target.trim(),
      created_at: createdAt,
      health_status: status,
      summary,
      ping: pingRes,
      dns: dnsRes,
      dns_hijack: hijackRes,
      dns_audit: auditRes,
      dual_stack: dualRes,
      ports: portsRes,
      whois: whoisRes,
      http_ssl: httpRes,
      traceroute: traceRes,
      mtu: mtuRes,
      http_security: secRes,
    };
  }, [hasAnyResult, pingRes, dnsRes, hijackRes, auditRes, dualRes, portsRes, whoisRes, httpRes, traceRes, mtuRes, secRes, savedId, target, createdAt]);

  const setStatus = (key: ModuleKey, st: ModuleStatus) => {
    setModStatus((prev) => ({ ...prev, [key]: st }));
  };

  const runModule = async (key: ModuleKey, targetOverride?: string) => {
    const t = (targetOverride ?? target).trim();
    if (!t) {
      onNotify("error", "Informe um endereço IP ou domínio válido.");
      return null;
    }
    setStatus(key, "running");
    try {
      if (key === "ping") {
        const res = await api.runPing(t);
        setPingRes(res);
        setStatus("ping", "done");
        return res;
      }
      if (key === "dns") {
        const res = await api.runDns(t);
        setDnsRes(res);
        setStatus("dns", "done");
        return res;
      }
      if (key === "ports") {
        const parsed = parsePorts(portsInput);
        const res = await api.runPorts(t, parsed.length ? parsed : [80, 443], portTimeout);
        setPortsRes(res);
        setStatus("ports", "done");
        return res;
      }
      if (key === "whois") {
        const res = await api.runWhois(t);
        setWhoisRes(res);
        setStatus("whois", "done");
        return res;
      }
      if (key === "http_ssl") {
        const res = await api.runHttpSsl(t);
        setHttpRes(res);
        setStatus("http_ssl", "done");
        return res;
      }
      if (key === "traceroute") {
        const res = await api.runTraceroute(t);
        setTraceRes(res);
        setStatus("traceroute", "done");
        return res;
      }
      if (key === "mtu") {
        const res = await api.runMtu(t);
        setMtuRes(res);
        setStatus("mtu", "done");
        return res;
      }
      if (key === "http_security") {
        const res = await api.runHttpSecurity(t);
        setSecRes(res);
        setStatus("http_security", "done");
        return res;
      }
      if (key === "dns_hijack") {
        const res = await api.runDnsHijack(t);
        setHijackRes(res);
        setStatus("dns_hijack", "done");
        return res;
      }
      if (key === "dns_audit") {
        const res = await api.runDnsAudit(t);
        setAuditRes(res);
        setStatus("dns_audit", "done");
        return res;
      }
      if (key === "dual_stack") {
        const res = await api.runDualStack(t);
        setDualRes(res);
        setStatus("dual_stack", "done");
        return res;
      }
    } catch (err) {
      setStatus(key, "error");
      onNotify(
        "error",
        `Falha no módulo ${key.toUpperCase()}: ${err instanceof Error ? err.message : "Erro"}`
      );
      return null;
    }
    return null;
  };

  const runAllParallel = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const cleanTarget = target.trim();
    if (!cleanTarget) {
      onNotify("error", "Informe um IP ou domínio para iniciar o diagnóstico.");
      return;
    }

    const nowIso = new Date().toISOString();
    setCreatedAt(nowIso);
    setSavedId(null);
    setPingRes(null);
    setDnsRes(null);
    setPortsRes(null);
    setWhoisRes(null);
    setHttpRes(null);
    setTraceRes(null);
    setMtuRes(null);
    setSecRes(null);
    setHijackRes(null);
    setAuditRes(null);
    setDualRes(null);

    const [ping, dns, dnsHijack, dnsAudit, dualStack, ports, whois, httpSsl, traceroute, mtu, httpSecurity] = await Promise.all([
      runModule("ping", cleanTarget) as Promise<QuickPingResult | null>,
      runModule("dns", cleanTarget) as Promise<DnsDiagnosticResult | null>,
      runModule("dns_hijack", cleanTarget) as Promise<DnsHijackResult | null>,
      runModule("dns_audit", cleanTarget) as Promise<DnsAuditResult | null>,
      runModule("dual_stack", cleanTarget) as Promise<DualStackResult | null>,
      runModule("ports", cleanTarget) as Promise<PortScanResult | null>,
      runModule("whois", cleanTarget) as Promise<WhoisGeoResult | null>,
      runModule("http_ssl", cleanTarget) as Promise<HttpSslResult | null>,
      runModule("traceroute", cleanTarget) as Promise<TracerouteResult | null>,
      runModule("mtu", cleanTarget) as Promise<PathMtuResult | null>,
      runModule("http_security", cleanTarget) as Promise<HttpSecurityResult | null>,
    ]);

    if (ping || dns || dnsHijack || dnsAudit || dualStack || ports || whois || httpSsl || traceroute || mtu || httpSecurity) {
      const { status, summary } = computeHealth(ping, httpSsl, ports);
      const report: FullDiagnosticReport = {
        target: ping?.target || dns?.target || cleanTarget,
        created_at: nowIso,
        health_status: status,
        summary,
        ping,
        dns,
        dns_hijack: dnsHijack,
        dns_audit: dnsAudit,
        dual_stack: dualStack,
        ports,
        whois,
        http_ssl: httpSsl,
        traceroute,
        mtu,
        http_security: httpSecurity,
      };

      if (autoSave) {
        try {
          const saved = await api.saveHistory({
            target: report.target,
            created_at: report.created_at,
            health_status: report.health_status,
            summary: report.summary,
            payload: report,
          });
          setSavedId(saved.id);
          onNotify(
            "success",
            `Diagnóstico completo concluído e salvo no histórico (#${saved.id}).`
          );
        } catch {
          onNotify("info", "Diagnóstico concluído, mas não foi possível salvar automaticamente.");
        }
      } else {
        onNotify("success", `Diagnóstico completo de '${report.target}' concluído.`);
      }
    }
  };

  const handleManualSave = async () => {
    if (!currentReport) return;
    setSaving(true);
    try {
      const saved = await api.saveHistory({
        target: currentReport.target,
        created_at: currentReport.created_at,
        health_status: currentReport.health_status,
        summary: currentReport.summary,
        payload: currentReport,
      });
      setSavedId(saved.id);
      onNotify("success", `Diagnóstico salvo no banco SQLite (#${saved.id}).`);
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "Erro ao salvar diagnóstico.");
    } finally {
      setSaving(false);
    }
  };

  const handleCopyMarkdown = async () => {
    if (!currentReport) return;
    const md = generateMarkdownReport(currentReport);
    try {
      await navigator.clipboard.writeText(md);
      onNotify("success", "Relatório Markdown copiado para a área de transferência!");
    } catch {
      onNotify("error", "Não foi possível copiar automaticamente. Use 'Baixar .md'.");
    }
  };

  const handleDownloadMarkdown = () => {
    if (!currentReport) return;
    downloadMarkdownFile(currentReport);
    onNotify("success", "Arquivo .md baixado com sucesso.");
  };

  const handleDownloadJson = () => {
    if (!currentReport) return;
    downloadJsonFile(currentReport);
    onNotify("success", "Relatório JSON exportado com sucesso.");
  };

  const handlePrintPdf = () => {
    window.print();
  };

  const progressSteps: { key: ModuleKey; label: string }[] = [
    { key: "ping", label: "ICMP Ping" },
    { key: "dns", label: "DNS Benchmark" },
    { key: "dns_hijack", label: "DNS Hijack (DoH)" },
    { key: "dns_audit", label: "Propagação & SPF" },
    { key: "dual_stack", label: "IPv4 vs IPv6" },
    { key: "ports", label: "Portas TCP" },
    { key: "whois", label: "WHOIS / BGP" },
    { key: "http_ssl", label: "HTTP / SSL" },
    { key: "mtu", label: "Path MTU" },
    { key: "http_security", label: "Segurança HTTP" },
    { key: "traceroute", label: "Traceroute" },
  ];

  const displayedPorts = useMemo(() => {
    if (!portsRes) return [];
    return onlyOpenPorts
      ? portsRes.ports.filter((p) => p.status === "open")
      : portsRes.ports;
  }, [portsRes, onlyOpenPorts]);

  const maxBenchMs = useMemo(() => {
    if (!dnsRes) return 1;
    const vals = dnsRes.benchmarks.map((b) => b.latency_ms ?? 0);
    return Math.max(1, ...vals);
  }, [dnsRes]);

  const maxHopMs = useMemo(() => {
    if (!traceRes) return 1;
    const vals = traceRes.hops.map((h) => h.avg_ms ?? 0);
    return Math.max(1, ...vals);
  }, [traceRes]);

  return (
    <div className="space-y-6">
      {/* Painel de Entrada e Controles */}
      <div className="noc-card noc-card-glow rounded-2xl p-5">
        <form onSubmit={runAllParallel} className="space-y-4">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
            <div className="relative flex-1">
              <Terminal className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-cyan-400" />
              <input
                type="text"
                value={target}
                onChange={(e) => setTarget(e.target.value)}
                placeholder="Digite o alvo: IP ou domínio (ex: google.com, 1.1.1.1, github.com)"
                className="w-full rounded-xl border border-slate-700 bg-slate-950 py-2.5 pl-10 pr-4 font-mono text-sm text-slate-100 placeholder-slate-500 outline-none transition focus:border-cyan-400 focus:ring-1 focus:ring-cyan-400/50"
              />
            </div>

            <button
              type="submit"
              disabled={anyRunning || !target.trim()}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-cyan-500 to-emerald-500 px-5 py-2.5 text-sm font-bold text-slate-950 shadow-lg shadow-cyan-500/20 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {anyRunning ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Zap className="h-4 w-4" />
              )}
              {anyRunning ? "Executando em Paralelo..." : "Executar Diagnóstico Completo"}
            </button>
          </div>

          {/* Presets de alvo + Configuração de Portas + Ações de Relatório */}
          <div className="flex flex-col gap-3 border-t border-slate-800/80 pt-3.5 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
                Presets:
              </span>
              {["cloudflare.com", "google.com", "1.1.1.1", "8.8.8.8", "github.com"].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setTarget(preset)}
                  className="rounded-lg border border-slate-800 bg-slate-900/90 px-2.5 py-1 font-mono text-xs text-slate-300 transition hover:border-cyan-500/40 hover:text-cyan-300"
                >
                  {preset}
                </button>
              ))}
              <label className="ml-2 inline-flex cursor-pointer items-center gap-1.5 text-xs text-slate-400">
                <input
                  type="checkbox"
                  checked={autoSave}
                  onChange={(e) => setAutoSave(e.target.checked)}
                  className="rounded border-slate-700 bg-slate-950 text-cyan-500 focus:ring-cyan-500"
                />
                Salvar automaticamente
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleManualSave}
                disabled={!currentReport || saving}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-200 transition hover:border-cyan-500/40 hover:text-cyan-300 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Save className="h-3.5 w-3.5" />
                {savedId ? `Salvo (#${savedId})` : "Salvar Diagnóstico"}
              </button>
              <button
                type="button"
                onClick={handleCopyMarkdown}
                disabled={!currentReport}
                className="inline-flex items-center gap-1.5 rounded-xl border border-cyan-500/30 bg-cyan-500/10 px-3 py-1.5 text-xs font-semibold text-cyan-300 transition hover:bg-cyan-500/20 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <ClipboardCopy className="h-3.5 w-3.5" />
                Copiar Markdown
              </button>
              <button
                type="button"
                onClick={handleDownloadMarkdown}
                disabled={!currentReport}
                className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-300 transition hover:bg-emerald-500/20 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Download className="h-3.5 w-3.5" />
                Baixar .md
              </button>
              <button
                type="button"
                onClick={handleDownloadJson}
                disabled={!currentReport}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-200 transition hover:border-cyan-500/40 hover:text-cyan-300 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <FileJson className="h-3.5 w-3.5" />
                Exportar JSON
              </button>
              <button
                type="button"
                onClick={handlePrintPdf}
                disabled={!currentReport}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-200 transition hover:border-emerald-500/40 hover:text-emerald-300 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Printer className="h-3.5 w-3.5" />
                Imprimir / PDF
              </button>
            </div>
          </div>

          {/* Barra de Progresso dos Módulos (Clicáveis para execução individual) */}
          <div className="no-print grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-8">
            {progressSteps.map((step) => {
              const st = modStatus[step.key];
              const styles =
                st === "running"
                  ? "border-cyan-500/50 bg-cyan-500/10 text-cyan-200"
                  : st === "done"
                    ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                    : st === "error"
                      ? "border-rose-500/40 bg-rose-500/10 text-rose-300"
                      : "border-slate-800 bg-slate-950/70 text-slate-400 hover:border-slate-700 hover:text-slate-200";
              return (
                <button
                  key={step.key}
                  type="button"
                  disabled={st === "running" || !target.trim()}
                  onClick={() => runModule(step.key)}
                  title={`Executar apenas ${step.label}`}
                  className={`flex items-center justify-between rounded-xl border px-3 py-2 text-xs font-medium transition ${styles}`}
                >
                  <span className="truncate">{step.label}</span>
                  {st === "running" ? (
                    <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-cyan-400" />
                  ) : st === "done" ? (
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                  ) : st === "error" ? (
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-rose-400" />
                  ) : (
                    <Play className="h-3 w-3 shrink-0 opacity-60" />
                  )}
                </button>
              );
            })}
          </div>
        </form>
      </div>

      {/* Banner de Saúde da Conexão + Resumo Ping */}
      {currentReport && (
        <div
          className={`rounded-2xl border p-4 ${
            currentReport.health_status === "healthy"
              ? "border-emerald-500/30 bg-emerald-950/25"
              : currentReport.health_status === "degraded"
                ? "border-amber-500/30 bg-amber-950/25"
                : "border-rose-500/30 bg-rose-950/25"
          }`}
        >
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <div className="flex items-center gap-3">
              {currentReport.health_status === "healthy" ? (
                <ShieldCheck className="h-7 w-7 text-emerald-400" />
              ) : currentReport.health_status === "degraded" ? (
                <AlertTriangle className="h-7 w-7 text-amber-400" />
              ) : (
                <ShieldAlert className="h-7 w-7 text-rose-400" />
              )}
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-sm font-bold text-slate-100">
                    {currentReport.target}
                  </span>
                  <span className="rounded-full border border-white/10 bg-black/30 px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-slate-300">
                    {currentReport.health_status === "healthy"
                      ? "Saudável"
                      : currentReport.health_status === "degraded"
                        ? "Degradado"
                        : "Crítico"}
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-slate-300">{currentReport.summary}</p>
              </div>
            </div>

            {pingRes && (
              <div className="flex flex-wrap items-center gap-3 font-mono text-xs">
                <span className="rounded-lg bg-slate-950/70 px-2.5 py-1 text-slate-300">
                  Méd:{" "}
                  <strong className="text-emerald-400">
                    {pingRes.avg_ms !== null ? `${pingRes.avg_ms.toFixed(1)}ms` : "—"}
                  </strong>
                </span>
                <span className="rounded-lg bg-slate-950/70 px-2.5 py-1 text-slate-300">
                  Jitter:{" "}
                  <strong className="text-cyan-300">
                    {pingRes.jitter_ms !== null ? `${pingRes.jitter_ms.toFixed(1)}ms` : "—"}
                  </strong>
                </span>
                <span className="rounded-lg bg-slate-950/70 px-2.5 py-1 text-slate-300">
                  Perda:{" "}
                  <strong
                    className={
                      pingRes.packet_loss_pct === 0 ? "text-emerald-400" : "text-rose-400"
                    }
                  >
                    {pingRes.packet_loss_pct.toFixed(1)}%
                  </strong>
                </span>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Grid Principal dos 5 Módulos */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        {/* 1. DNS Benchmark & Lookup */}
        <section className="noc-card rounded-2xl p-5">
          <div className="flex items-center justify-between border-b border-slate-800/80 pb-3">
            <div className="flex items-center gap-2">
              <Globe className="h-4 w-4 text-cyan-400" />
              <h3 className="text-sm font-semibold text-slate-100">DNS Benchmark &amp; Lookup</h3>
            </div>
            <button
              type="button"
              onClick={() => runModule("dns")}
              disabled={modStatus.dns === "running" || !target.trim()}
              className="rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-cyan-300 hover:border-cyan-500/40 disabled:opacity-50"
            >
              {modStatus.dns === "running" ? "Consultando..." : "Executar"}
            </button>
          </div>

          {!dnsRes ? (
            <div className="py-8 text-center text-xs text-slate-500">
              {modStatus.dns === "running"
                ? "Comparando Cloudflare, Google, Quad9 e OpenDNS..."
                : "Execute para consultar registros DNS e comparar resolvedores."}
            </div>
          ) : dnsRes.is_ip ? (
            <div className="mt-4 rounded-xl border border-slate-800 bg-slate-950/70 p-4 font-mono text-xs">
              <div className="text-slate-400">Alvo informado é um endereço IP.</div>
              <div className="mt-2 text-slate-200">
                DNS Reverso (PTR):{" "}
                <span className="text-cyan-300">{dnsRes.reverse_ptr || "Não encontrado"}</span>
              </div>
            </div>
          ) : (
            <div className="mt-4 space-y-4">
              {/* Benchmark dos 4 Resolvedores */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-[11px] uppercase tracking-wider text-slate-400">
                  <span>Comparativo de Resolvedores</span>
                  {dnsRes.fastest_resolver && (
                    <span className="inline-flex items-center gap-1 font-mono text-emerald-400">
                      <Award className="h-3.5 w-3.5" />
                      Mais rápido: {dnsRes.fastest_resolver}
                    </span>
                  )}
                </div>
                <div className="space-y-2">
                  {dnsRes.benchmarks.map((b) => {
                    const pct =
                      b.ok && b.latency_ms !== null
                        ? Math.max(8, Math.min(100, (b.latency_ms / maxBenchMs) * 100))
                        : 100;
                    return (
                      <div
                        key={b.ip}
                        className={`rounded-xl border p-2.5 ${
                          b.fastest
                            ? "border-emerald-500/40 bg-emerald-950/20"
                            : "border-slate-800/80 bg-slate-950/60"
                        }`}
                      >
                        <div className="flex items-center justify-between text-xs">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-slate-200">{b.name}</span>
                            <span className="font-mono text-[11px] text-slate-500">{b.ip}</span>
                            {b.fastest && (
                              <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-300">
                                MAIS RÁPIDO
                              </span>
                            )}
                          </div>
                          <span
                            className={`font-mono font-bold ${
                              !b.ok
                                ? "text-rose-400"
                                : b.fastest
                                  ? "text-emerald-400"
                                  : "text-cyan-300"
                            }`}
                          >
                            {b.ok && b.latency_ms !== null
                              ? `${b.latency_ms.toFixed(1)} ms`
                              : b.error || "Falha"}
                          </span>
                        </div>
                        <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                          <div
                            className={`h-full rounded-full ${
                              !b.ok
                                ? "bg-rose-500/70"
                                : b.fastest
                                  ? "bg-emerald-400"
                                  : "bg-cyan-400/80"
                            }`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Registros DNS */}
              <div className="space-y-2">
                <div className="text-[11px] uppercase tracking-wider text-slate-400">
                  Registros DNS
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {Object.entries(dnsRes.records).map(([rtype, vals]) => (
                    <div
                      key={rtype}
                      className="rounded-xl border border-slate-800/80 bg-slate-950/70 p-2.5"
                    >
                      <div className="font-mono text-[11px] font-bold text-cyan-400">{rtype}</div>
                      {vals.length === 0 ? (
                        <div className="mt-1 font-mono text-[11px] text-slate-600">—</div>
                      ) : (
                        <ul className="mt-1 space-y-0.5 font-mono text-[11px] text-slate-300">
                          {vals.slice(0, 4).map((v, idx) => (
                            <li key={idx} className="truncate" title={v}>
                              {v}
                            </li>
                          ))}
                          {vals.length > 4 && (
                            <li className="text-slate-500">+{vals.length - 4} registro(s)</li>
                          )}
                        </ul>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </section>

        {/* 2. Scanner de Portas TCP Assíncrono */}
        <section className="noc-card rounded-2xl p-5">
          <div className="flex items-center justify-between border-b border-slate-800/80 pb-3">
            <div className="flex items-center gap-2">
              <Radar className="h-4 w-4 text-emerald-400" />
              <h3 className="text-sm font-semibold text-slate-100">
                Scanner de Portas TCP Assíncrono
              </h3>
            </div>
            <button
              type="button"
              onClick={() => runModule("ports")}
              disabled={modStatus.ports === "running" || !target.trim()}
              className="rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-cyan-300 hover:border-cyan-500/40 disabled:opacity-50"
            >
              {modStatus.ports === "running" ? "Escaneando..." : "Executar"}
            </button>
          </div>

          {/* Configuração de Portas e Timeout */}
          <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
            <input
              type="text"
              value={portsInput}
              onChange={(e) => setPortsInput(e.target.value)}
              placeholder="Portas (ex: 22, 80, 443, 8080)"
              className="flex-1 rounded-xl border border-slate-800 bg-slate-950/90 px-3 py-1.5 font-mono text-xs text-slate-200 outline-none focus:border-cyan-500/60"
            />
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] text-slate-400">Timeout:</span>
              <input
                type="number"
                step={0.5}
                min={0.5}
                max={8}
                value={portTimeout}
                onChange={(e) => setPortTimeout(Number(e.target.value) || 1.5)}
                className="w-16 rounded-xl border border-slate-800 bg-slate-950/90 px-2 py-1.5 font-mono text-xs text-slate-200 outline-none focus:border-cyan-500/60"
              />
              <span className="font-mono text-[11px] text-slate-500">s</span>
            </div>
          </div>

          {!portsRes ? (
            <div className="py-8 text-center text-xs text-slate-500">
              {modStatus.ports === "running"
                ? "Testando conexões TCP assíncronas..."
                : "Personalize as portas acima ou use o preset padrão NOC."}
            </div>
          ) : (
            <div className="mt-3 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 font-mono">
                  <span className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-emerald-300">
                    {portsRes.open_count} aberta(s)
                  </span>
                  <span className="text-slate-400">
                    de {portsRes.total_scanned} em {portsRes.duration_ms.toFixed(0)}ms
                  </span>
                </div>
                <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-slate-400">
                  <input
                    type="checkbox"
                    checked={onlyOpenPorts}
                    onChange={(e) => setOnlyOpenPorts(e.target.checked)}
                    className="rounded border-slate-700 bg-slate-950 text-emerald-500"
                  />
                  Mostrar só abertas
                </label>
              </div>

              <div className="max-h-72 overflow-y-auto rounded-xl border border-slate-800/80">
                <table className="w-full text-left font-mono text-xs">
                  <thead className="sticky top-0 bg-slate-950 text-[10px] uppercase tracking-wider text-slate-400">
                    <tr>
                      <th className="px-3 py-2">Porta</th>
                      <th className="px-3 py-2">Serviço</th>
                      <th className="px-3 py-2">Status</th>
                      <th className="px-3 py-2 text-right">Tempo TCP</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {displayedPorts.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="px-3 py-4 text-center text-slate-500">
                          Nenhuma porta aberta encontrada nesta seleção.
                        </td>
                      </tr>
                    ) : (
                      displayedPorts.map((item) => (
                        <tr key={item.port} className="hover:bg-slate-900/50">
                          <td className="px-3 py-2 font-bold text-slate-200">{item.port}</td>
                          <td className="px-3 py-2 font-sans text-slate-300">{item.service}</td>
                          <td className="px-3 py-2">
                            {item.status === "open" ? (
                              <span className="rounded-full border border-emerald-500/30 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                                ABERTA
                              </span>
                            ) : item.status === "closed" ? (
                              <span className="rounded-full border border-slate-700 bg-slate-800/70 px-2 py-0.5 text-[10px] text-slate-400">
                                FECHADA
                              </span>
                            ) : (
                              <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10px] text-amber-300">
                                TIMEOUT
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2 text-right text-slate-300">
                            {item.response_ms !== null ? `${item.response_ms.toFixed(1)} ms` : "—"}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </section>

        {/* 3. WHOIS / ASN / Geolocalização IP */}
        <section className="noc-card rounded-2xl p-5">
          <div className="flex items-center justify-between border-b border-slate-800/80 pb-3">
            <div className="flex items-center gap-2">
              <Network className="h-4 w-4 text-cyan-400" />
              <h3 className="text-sm font-semibold text-slate-100">
                WHOIS / ASN &amp; Geolocalização IP
              </h3>
            </div>
            <button
              type="button"
              onClick={() => runModule("whois")}
              disabled={modStatus.whois === "running" || !target.trim()}
              className="rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-cyan-300 hover:border-cyan-500/40 disabled:opacity-50"
            >
              {modStatus.whois === "running" ? "Consultando..." : "Executar"}
            </button>
          </div>

          {!whoisRes ? (
            <div className="py-8 text-center text-xs text-slate-500">
              {modStatus.whois === "running"
                ? "Consultando ASN, provedor e geolocalização..."
                : "Execute para identificar ASN, organização, país e fuso horário."}
            </div>
          ) : whoisRes.error ? (
            <div className="mt-4 rounded-xl border border-rose-500/30 bg-rose-950/20 p-3 text-xs text-rose-300">
              {whoisRes.error}
            </div>
          ) : (
            <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {[
                { label: "IP Resolvido", value: whoisRes.resolved_ip, mono: true },
                {
                  label: "ASN",
                  value: whoisRes.asn
                    ? `${whoisRes.asn}${whoisRes.as_name ? ` — ${whoisRes.as_name}` : ""}`
                    : "—",
                  mono: true,
                },
                { label: "Organização", value: whoisRes.org || "—" },
                { label: "Provedor (ISP)", value: whoisRes.isp || "—" },
                {
                  label: "Prefixo BGP / RIR",
                  value: [whoisRes.bgp_prefix, whoisRes.rir].filter(Boolean).join(" • ") || "—",
                  mono: true,
                },
                {
                  label: "País / Região / Cidade",
                  value:
                    [whoisRes.city, whoisRes.region, whoisRes.country]
                      .filter(Boolean)
                      .join(", ") || "—",
                },
                { label: "Fuso Horário", value: whoisRes.timezone || "—", mono: true },
              ].map((field) => (
                <div
                  key={field.label}
                  className="rounded-xl border border-slate-800/80 bg-slate-950/70 p-3"
                >
                  <div className="text-[10px] uppercase tracking-wider text-slate-500">
                    {field.label}
                  </div>
                  <div
                    className={`mt-1 text-xs font-medium text-slate-200 ${
                      field.mono ? "font-mono text-cyan-300" : ""
                    }`}
                  >
                    {field.value}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* 4. Check HTTP/HTTPS & SSL */}
        <section className="noc-card rounded-2xl p-5">
          <div className="flex items-center justify-between border-b border-slate-800/80 pb-3">
            <div className="flex items-center gap-2">
              <Lock className="h-4 w-4 text-emerald-400" />
              <h3 className="text-sm font-semibold text-slate-100">Check HTTP/HTTPS &amp; SSL</h3>
            </div>
            <button
              type="button"
              onClick={() => runModule("http_ssl")}
              disabled={modStatus.http_ssl === "running" || !target.trim()}
              className="rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-cyan-300 hover:border-cyan-500/40 disabled:opacity-50"
            >
              {modStatus.http_ssl === "running" ? "Verificando..." : "Executar"}
            </button>
          </div>

          {!httpRes ? (
            <div className="py-8 text-center text-xs text-slate-500">
              {modStatus.http_ssl === "running"
                ? "Verificando TTFB, redirecionamentos e certificado TLS..."
                : "Execute para testar status HTTP, TTFB e validade do certificado SSL."}
            </div>
          ) : (
            <div className="mt-4 space-y-3">
              {httpRes.error && httpRes.status_code === null ? (
                <div className="rounded-xl border border-amber-500/30 bg-amber-950/20 p-3 text-xs text-amber-300">
                  {httpRes.error}
                </div>
              ) : (
                <div className="grid grid-cols-3 gap-2">
                  <div className="rounded-xl border border-slate-800/80 bg-slate-950/70 p-2.5">
                    <div className="text-[10px] uppercase tracking-wider text-slate-500">
                      Status HTTP
                    </div>
                    <div
                      className={`mt-1 font-mono text-base font-bold ${
                        httpRes.status_code && httpRes.status_code < 400
                          ? "text-emerald-400"
                          : "text-rose-400"
                      }`}
                    >
                      {httpRes.status_code ?? "—"}
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-800/80 bg-slate-950/70 p-2.5">
                    <div className="text-[10px] uppercase tracking-wider text-slate-500">TTFB</div>
                    <div className="mt-1 font-mono text-base font-bold text-cyan-300">
                      {httpRes.ttfb_ms !== null ? `${httpRes.ttfb_ms.toFixed(0)}ms` : "—"}
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-800/80 bg-slate-950/70 p-2.5">
                    <div className="text-[10px] uppercase tracking-wider text-slate-500">
                      Redirects
                    </div>
                    <div className="mt-1 font-mono text-base font-bold text-slate-200">
                      {httpRes.redirects.length}
                    </div>
                  </div>
                </div>
              )}

              {httpRes.final_url && (
                <div className="rounded-xl border border-slate-800/80 bg-slate-950/70 p-3 text-xs space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500">URL Final:</span>
                    <span className="font-mono text-slate-200 truncate">{httpRes.final_url}</span>
                  </div>
                  {httpRes.server && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500">Servidor:</span>
                      <span className="font-mono text-slate-300">{httpRes.server}</span>
                    </div>
                  )}
                </div>
              )}

              {/* Certificado SSL */}
              {httpRes.ssl && (
                <div
                  className={`rounded-xl border p-3 text-xs ${
                    httpRes.ssl.valid
                      ? "border-emerald-500/30 bg-emerald-950/15"
                      : "border-rose-500/30 bg-rose-950/15"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-200 flex items-center gap-1.5">
                      <Server className="h-3.5 w-3.5 text-cyan-400" />
                      Certificado SSL/TLS
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-bold ${
                        httpRes.ssl.valid
                          ? "bg-emerald-500/20 text-emerald-300"
                          : "bg-rose-500/20 text-rose-300"
                      }`}
                    >
                      {httpRes.ssl.valid ? httpRes.ssl.protocol || "VÁLIDO" : "INDISPONÍVEL / INVÁLIDO"}
                    </span>
                  </div>

                  {httpRes.ssl.valid ? (
                    <div className="mt-2 space-y-1 text-[11px]">
                      <div className="flex justify-between gap-2">
                        <span className="text-slate-400">Emissor:</span>
                        <span className="font-mono text-slate-200 truncate">
                          {httpRes.ssl.issuer || "—"}
                        </span>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span className="text-slate-400">Expira em:</span>
                        <span className="font-mono text-emerald-300">
                          {httpRes.ssl.not_after
                            ? `${new Date(httpRes.ssl.not_after).toLocaleDateString("pt-BR")} (${httpRes.ssl.days_remaining ?? "?"} dias)`
                            : "—"}
                        </span>
                      </div>
                    </div>
                  ) : (
                    <p className="mt-1.5 font-mono text-[11px] text-rose-300">
                      {httpRes.ssl.error || "Sem SSL ativo na porta 443."}
                    </p>
                  )}
                </div>
              )}
            </div>
          )}
        </section>
      </div>

      {/* Novos Módulos v2.0: Path MTU Discovery & Análise de Segurança HTTP */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        {/* 6. Path MTU Discovery */}
        <section className="noc-card rounded-2xl p-5">
          <div className="flex items-center justify-between border-b border-slate-800/80 pb-3">
            <div className="flex items-center gap-2">
              <Layers className="h-4 w-4 text-cyan-400" />
              <h3 className="text-sm font-semibold text-slate-100">
                Path MTU Discovery (Teste de Fragmentação)
              </h3>
            </div>
            <button
              type="button"
              onClick={() => runModule("mtu")}
              disabled={modStatus.mtu === "running" || !target.trim()}
              className="no-print rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-cyan-300 hover:border-cyan-500/40 disabled:opacity-50"
            >
              {modStatus.mtu === "running" ? "Testando MTU..." : "Executar"}
            </button>
          </div>

          {!mtuRes ? (
            <div className="py-8 text-center text-xs text-slate-500">
              {modStatus.mtu === "running"
                ? "Executando busca binária ICMP com DF=1 (1200–1500 bytes)..."
                : "Execute para descobrir o MTU máximo sem fragmentação (Ethernet 1500 / PPPoE 1492 / VPN)."}
            </div>
          ) : mtuRes.error && !mtuRes.mtu_bytes ? (
            <div className="mt-4 rounded-xl border border-amber-500/30 bg-amber-950/20 p-3 text-xs text-amber-300">
              {mtuRes.explanation || mtuRes.error}
            </div>
          ) : (
            <div className="mt-4 space-y-3">
              <div className="grid grid-cols-3 gap-2">
                <div className="rounded-xl border border-slate-800/80 bg-slate-950/70 p-3">
                  <div className="text-[10px] uppercase tracking-wider text-slate-500">MTU Máximo</div>
                  <div
                    className={`mt-1 font-mono text-lg font-bold ${
                      mtuRes.classification === "ethernet_1500"
                        ? "text-emerald-400"
                        : mtuRes.classification === "pppoe_1492"
                          ? "text-cyan-300"
                          : "text-amber-300"
                    }`}
                  >
                    {mtuRes.mtu_bytes ? `${mtuRes.mtu_bytes} B` : "—"}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-800/80 bg-slate-950/70 p-3">
                  <div className="text-[10px] uppercase tracking-wider text-slate-500">Payload ICMP</div>
                  <div className="mt-1 font-mono text-lg font-bold text-slate-200">
                    {mtuRes.max_payload_bytes ? `${mtuRes.max_payload_bytes} B` : "—"}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-800/80 bg-slate-950/70 p-3">
                  <div className="text-[10px] uppercase tracking-wider text-slate-500">Perfil</div>
                  <div className="mt-1 font-mono text-xs font-bold text-cyan-300">
                    {mtuRes.classification === "ethernet_1500"
                      ? "ETHERNET 1500"
                      : mtuRes.classification === "pppoe_1492"
                        ? "PPPoE 1492"
                        : mtuRes.classification === "vpn_tunnel"
                          ? "VPN / TÚNEL"
                          : "REDUZIDO"}
                  </div>
                </div>
              </div>
              <p className="rounded-xl border border-slate-800/80 bg-slate-950/60 p-3 text-xs text-slate-300">
                {mtuRes.explanation}
              </p>
              <div className="flex flex-wrap gap-1.5 font-mono text-[10px]">
                {mtuRes.probes.map((p, idx) => (
                  <span
                    key={idx}
                    className={`rounded-md border px-2 py-0.5 ${
                      p.ok
                        ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                        : "border-rose-500/30 bg-rose-500/10 text-rose-300"
                    }`}
                  >
                    MTU {p.mtu_bytes}: {p.ok ? "OK" : p.fragmented ? "FRAG" : "FAIL"}
                  </span>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* 7. Análise de Segurança HTTP & Cabeçalhos */}
        <section className="noc-card rounded-2xl p-5">
          <div className="flex items-center justify-between border-b border-slate-800/80 pb-3">
            <div className="flex items-center gap-2">
              <Shield className="h-4 w-4 text-emerald-400" />
              <h3 className="text-sm font-semibold text-slate-100">
                Análise de Segurança HTTP &amp; Cabeçalhos
              </h3>
            </div>
            <button
              type="button"
              onClick={() => runModule("http_security")}
              disabled={modStatus.http_security === "running" || !target.trim()}
              className="no-print rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-cyan-300 hover:border-cyan-500/40 disabled:opacity-50"
            >
              {modStatus.http_security === "running" ? "Analisando..." : "Executar"}
            </button>
          </div>

          {!secRes ? (
            <div className="py-8 text-center text-xs text-slate-500">
              {modStatus.http_security === "running"
                ? "Inspecionando HSTS, CSP, X-Frame-Options, TLS e expiração SSL..."
                : "Execute para auditar cabeçalhos de segurança HTTP e validade do certificado SSL."}
            </div>
          ) : secRes.error ? (
            <div className="mt-4 rounded-xl border border-amber-500/30 bg-amber-950/20 p-3 text-xs text-amber-300">
              {secRes.error}
            </div>
          ) : (
            <div className="mt-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                <div className="flex items-center gap-3">
                  <div
                    className={`flex h-10 w-10 items-center justify-center rounded-xl border font-mono text-lg font-black ${
                      secRes.grade === "A" || secRes.grade === "B"
                        ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                        : secRes.grade === "C"
                          ? "border-amber-500/40 bg-amber-500/15 text-amber-300"
                          : "border-rose-500/40 bg-rose-500/15 text-rose-300"
                    }`}
                  >
                    {secRes.grade}
                  </div>
                  <div className="text-xs">
                    <div className="font-semibold text-slate-100">
                      Pontuação: <span className="font-mono text-cyan-300">{secRes.score}/100</span>
                    </div>
                    <div className="font-mono text-[11px] text-slate-400">
                      TLS: {secRes.tls_version || "—"}
                    </div>
                  </div>
                </div>

                {secRes.ssl_days_remaining !== null && (
                  <span
                    className={`rounded-full border px-2.5 py-1 font-mono text-[10px] font-bold ${
                      secRes.ssl_expiring_soon
                        ? "border-rose-500/50 bg-rose-500/20 text-rose-300 animate-pulse"
                        : "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                    }`}
                  >
                    {secRes.ssl_expiring_soon
                      ? `ALERTA SSL: EXPIRA EM ${secRes.ssl_days_remaining} DIAS`
                      : `SSL: ${secRes.ssl_days_remaining} dias restantes`}
                  </span>
                )}
              </div>

              <div className="space-y-1.5">
                {secRes.headers.map((h) => (
                  <div
                    key={h.name}
                    className="flex items-center justify-between gap-2 rounded-lg border border-slate-800/70 bg-slate-950/60 px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-mono text-[11px] font-semibold text-slate-200">
                        {h.name}
                      </div>
                      <div className="truncate text-[10px] text-slate-500">
                        {h.value || h.recommendation}
                      </div>
                    </div>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 font-mono text-[10px] font-bold ${
                        h.severity === "ok"
                          ? "bg-emerald-500/15 text-emerald-300"
                          : h.severity === "info"
                            ? "bg-cyan-500/15 text-cyan-300"
                            : "bg-amber-500/15 text-amber-300"
                      }`}
                    >
                      {h.present ? "PRESENTE" : "AUSENTE"}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Detector de DNS Hijacking & Integridade (DoH vs DNS Local — v4.0) */}
      <section className="noc-card rounded-2xl p-5">
        <div className="flex items-center justify-between border-b border-slate-800/80 pb-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-cyan-400" />
            <h3 className="text-sm font-semibold text-slate-100">
              Detector de DNS Hijacking &amp; Integridade (Local vs DoH Cloudflare/Google)
            </h3>
          </div>
          <button
            type="button"
            onClick={() => runModule("dns_hijack")}
            disabled={modStatus.dns_hijack === "running" || !target.trim()}
            className="no-print rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-cyan-300 hover:border-cyan-500/40 disabled:opacity-50"
          >
            {modStatus.dns_hijack === "running" ? "Comparando DoH..." : "Executar"}
          </button>
        </div>

        {!hijackRes ? (
          <div className="py-6 text-center text-xs text-slate-500">
            {modStatus.dns_hijack === "running"
              ? "Comparando resolução DNS local com DNS-over-HTTPS (1.1.1.1 e dns.google)..."
              : "Execute para verificar integridade DNS e detectar possível interceptação/bloqueio."}
          </div>
        ) : (
          <div className="mt-4 space-y-3">
            <div
              className={`rounded-xl border p-3 text-xs ${
                hijackRes.status === "clean" || hijackRes.status === "clean_cdn"
                  ? "border-emerald-500/35 bg-emerald-950/20 text-emerald-200"
                  : hijackRes.status === "hijacked"
                    ? "border-rose-500/45 bg-rose-950/25 text-rose-200"
                    : "border-amber-500/35 bg-amber-950/20 text-amber-200"
              }`}
            >
              <strong className="uppercase font-mono mr-2">[{hijackRes.status}]</strong>
              {hijackRes.verdict}
            </div>

            {!hijackRes.is_ip && (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-3 font-mono text-xs">
                <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                  <div className="text-[10px] uppercase text-slate-500">
                    DNS Local ({hijackRes.local_ms ? `${hijackRes.local_ms}ms` : "—"})
                  </div>
                  <div className="mt-1 text-cyan-300 break-all">
                    {hijackRes.local_ips.length ? hijackRes.local_ips.join(", ") : hijackRes.local_error || "—"}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                  <div className="text-[10px] uppercase text-slate-500">
                    Cloudflare DoH ({hijackRes.cloudflare_doh_ms ? `${hijackRes.cloudflare_doh_ms}ms` : "—"})
                  </div>
                  <div className="mt-1 text-emerald-300 break-all">
                    {hijackRes.cloudflare_doh_ips.length
                      ? hijackRes.cloudflare_doh_ips.join(", ")
                      : hijackRes.cloudflare_doh_error || "—"}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                  <div className="text-[10px] uppercase text-slate-500">
                    Google DoH ({hijackRes.google_doh_ms ? `${hijackRes.google_doh_ms}ms` : "—"})
                  </div>
                  <div className="mt-1 text-emerald-300 break-all">
                    {hijackRes.google_doh_ips.length
                      ? hijackRes.google_doh_ips.join(", ")
                      : hijackRes.google_doh_error || "—"}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Auditoria de Propagação DNS (6 Resolvedores) & Segurança de E-mail SPF/DMARC (v5.0) */}
      <section className="noc-card rounded-2xl p-5">
        <div className="flex items-center justify-between border-b border-slate-800/80 pb-3">
          <div className="flex items-center gap-2">
            <Globe className="h-4 w-4 noc-accent-text" />
            <h3 className="text-sm font-semibold text-slate-100">
              Auditoria de Propagação DNS (6 Resolvedores) &amp; Segurança de E-mail (SPF / DMARC / MX)
            </h3>
          </div>
          <button
            type="button"
            onClick={() => runModule("dns_audit")}
            disabled={modStatus.dns_audit === "running" || !target.trim()}
            className="no-print rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-cyan-300 hover:border-cyan-500/40 disabled:opacity-50"
          >
            {modStatus.dns_audit === "running" ? "Auditando..." : "Executar"}
          </button>
        </div>

        {!auditRes ? (
          <div className="py-6 text-center text-xs text-slate-500">
            {modStatus.dns_audit === "running"
              ? "Consultando Cloudflare, Google, Quad9, OpenDNS, AdGuard, Level3 + SPF/DMARC/MX..."
              : "Execute para verificar propagação global do domínio e proteção de e-mail contra spoofing."}
          </div>
        ) : auditRes.is_ip ? (
          <div className="mt-3 rounded-xl border border-slate-800 bg-slate-950/70 p-3 text-xs text-slate-400">
            {auditRes.propagation_summary}
          </div>
        ) : (
          <div className="mt-4 space-y-4">
            {/* Propagação 6 Resolvedores */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-slate-300">{auditRes.propagation_summary}</span>
                <span className="rounded-full border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-0.5 font-mono text-[10px] font-bold text-emerald-300">
                  PROPAGAÇÃO: {auditRes.propagation_pct}%
                </span>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3 font-mono text-xs">
                {auditRes.resolvers.map((r) => (
                  <div
                    key={r.resolver_ip}
                    className="rounded-xl border border-slate-800 bg-slate-950/70 p-2.5"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-sans font-semibold text-slate-200">{r.name}</span>
                      <span className={r.ok ? "text-emerald-400" : "text-rose-400"}>
                        {r.ok && r.latency_ms !== null ? `${r.latency_ms}ms` : r.error || "Falha"}
                      </span>
                    </div>
                    <div className="mt-1 text-[11px] text-cyan-300 truncate">
                      {r.ips.length ? r.ips.join(", ") : "—"}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Segurança de E-mail MX / SPF / DMARC */}
            {auditRes.email_security && (
              <div className="space-y-2 border-t border-slate-800/80 pt-3">
                <div
                  className={`rounded-xl border p-3 text-xs flex flex-wrap items-center justify-between gap-2 ${
                    auditRes.email_security.status === "protected"
                      ? "border-emerald-500/35 bg-emerald-950/20 text-emerald-200"
                      : auditRes.email_security.status === "partial"
                        ? "border-amber-500/35 bg-amber-950/20 text-amber-200"
                        : "border-rose-500/40 bg-rose-950/20 text-rose-200"
                  }`}
                >
                  <span>
                    <strong className="font-mono uppercase mr-2">
                      [E-MAIL: {auditRes.email_security.status}]
                    </strong>
                    {auditRes.email_security.verdict}
                  </span>
                  <span className="font-mono font-bold">
                    Score {auditRes.email_security.score}/100
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-2 md:grid-cols-3 font-mono text-[11px]">
                  <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-2.5">
                    <div className="text-[10px] text-slate-500">MX ({auditRes.email_security.mx_records.length})</div>
                    <div className="mt-1 text-slate-300 truncate">
                      {auditRes.email_security.mx_records.slice(0, 2).join(", ") || "Nenhum MX"}
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-2.5">
                    <div className="text-[10px] text-slate-500">
                      SPF: {auditRes.email_security.spf_present ? "PRESENTE" : "AUSENTE"}
                    </div>
                    <div className="mt-1 text-cyan-300 truncate" title={auditRes.email_security.spf_record || ""}>
                      {auditRes.email_security.spf_record || "Não configurado"}
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-2.5">
                    <div className="text-[10px] text-slate-500">
                      DMARC: {auditRes.email_security.dmarc_present ? `p=${auditRes.email_security.dmarc_policy || "?"}` : "AUSENTE"}
                    </div>
                    <div className="mt-1 text-emerald-300 truncate" title={auditRes.email_security.dmarc_record || ""}>
                      {auditRes.email_security.dmarc_record || "Não configurado"}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Teste Dual-Stack (IPv4 vs IPv6 — v6.0) */}
      <section className="noc-card rounded-2xl p-5">
        <div className="flex items-center justify-between border-b border-slate-800/80 pb-3">
          <div className="flex items-center gap-2">
            <Network className="h-4 w-4 noc-accent-text" />
            <h3 className="text-sm font-semibold text-slate-100">
              Teste Dual-Stack (Latência Real IPv4 vs IPv6)
            </h3>
          </div>
          <button
            type="button"
            onClick={() => runModule("dual_stack")}
            disabled={modStatus.dual_stack === "running" || !target.trim()}
            className="no-print rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-cyan-300 hover:border-cyan-500/40 disabled:opacity-50"
          >
            {modStatus.dual_stack === "running" ? "Testando..." : "Executar"}
          </button>
        </div>

        {!dualRes ? (
          <div className="py-5 text-center text-xs text-slate-500">
            {modStatus.dual_stack === "running"
              ? "Comparando handshake TCP real em IPv4 e IPv6..."
              : "Execute para comparar qual protocolo (IPv4 ou IPv6) responde mais rápido."}
          </div>
        ) : (
          <div className="mt-4 space-y-3">
            <div className="rounded-xl border border-cyan-500/30 bg-cyan-950/20 p-3 text-xs text-cyan-200">
              {dualRes.summary}
            </div>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 font-mono text-xs">
              <div
                className={`rounded-xl border p-3.5 ${
                  dualRes.winner === "ipv4"
                    ? "border-emerald-500/45 bg-emerald-950/20"
                    : "border-slate-800 bg-slate-950/70"
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-200">IPv4 (AF_INET)</span>
                  <span className={dualRes.ipv4.supported ? "text-emerald-400 font-bold" : "text-rose-400"}>
                    {dualRes.ipv4.supported && dualRes.ipv4.latency_ms !== null
                      ? `${dualRes.ipv4.latency_ms} ms`
                      : dualRes.ipv4.error || "Indisponível"}
                  </span>
                </div>
                <div className="mt-1 text-[11px] text-cyan-300">{dualRes.ipv4.ip || "—"}</div>
              </div>
              <div
                className={`rounded-xl border p-3.5 ${
                  dualRes.winner === "ipv6"
                    ? "border-emerald-500/45 bg-emerald-950/20"
                    : "border-slate-800 bg-slate-950/70"
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-200">IPv6 (AF_INET6)</span>
                  <span className={dualRes.ipv6.supported ? "text-emerald-400 font-bold" : "text-slate-500"}>
                    {dualRes.ipv6.supported && dualRes.ipv6.latency_ms !== null
                      ? `${dualRes.ipv6.latency_ms} ms`
                      : dualRes.ipv6.error || "Indisponível"}
                  </span>
                </div>
                <div className="mt-1 text-[11px] text-cyan-300 break-all">{dualRes.ipv6.ip || "—"}</div>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* 5. Traceroute Visual (Largura Total) */}
      <section className="noc-card rounded-2xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 pb-3">
          <div className="flex items-center gap-2">
            <Route className="h-4 w-4 text-cyan-400" />
            <h3 className="text-sm font-semibold text-slate-100">
              Traceroute Visual (tracert -d -h 20 -w 1000)
            </h3>
            {traceRes && (
              <span className="rounded-full border border-slate-700 bg-slate-900 px-2 py-0.5 font-mono text-[10px] text-slate-300">
                {traceRes.total_hops} saltos • {(traceRes.duration_ms / 1000).toFixed(1)}s
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => runModule("traceroute")}
            disabled={modStatus.traceroute === "running" || !target.trim()}
            className="rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-cyan-300 hover:border-cyan-500/40 disabled:opacity-50"
          >
            {modStatus.traceroute === "running" ? "Rastreando rota..." : "Executar"}
          </button>
        </div>

        {!traceRes ? (
          <div className="py-8 text-center text-xs text-slate-500">
            {modStatus.traceroute === "running" ? (
              <span className="inline-flex items-center gap-2 text-cyan-300">
                <Loader2 className="h-4 w-4 animate-spin" />
                Executando traceroute assíncrono (pode levar alguns segundos)...
              </span>
            ) : (
              "Execute para visualizar cada salto até o destino e identificar gargalos de latência."
            )}
          </div>
        ) : traceRes.error && traceRes.hops.length === 0 ? (
          <div className="mt-4 rounded-xl border border-rose-500/30 bg-rose-950/20 p-3 text-xs text-rose-300">
            {traceRes.error}
          </div>
        ) : (
          <div className="mt-4 space-y-2">
            {traceRes.hops.map((hop) => {
              const barPct =
                hop.avg_ms !== null
                  ? Math.max(6, Math.min(100, (hop.avg_ms / maxHopMs) * 100))
                  : 0;
              const rowClass = hop.timed_out
                ? "border-slate-800/70 bg-slate-950/40"
                : hop.is_bottleneck
                  ? "border-amber-500/40 bg-amber-950/20"
                  : "border-slate-800/80 bg-slate-950/70";

              return (
                <div
                  key={hop.hop}
                  className={`flex flex-col gap-2 rounded-xl border px-3.5 py-2.5 sm:flex-row sm:items-center ${rowClass}`}
                >
                  {/* Número do Hop + Conector */}
                  <div className="flex items-center gap-3 sm:w-52 shrink-0">
                    <span
                      className={`flex h-6 w-6 items-center justify-center rounded-full font-mono text-[11px] font-bold ${
                        hop.timed_out
                          ? "bg-slate-800 text-slate-500"
                          : hop.is_bottleneck
                            ? "bg-amber-500/20 text-amber-300 ring-1 ring-amber-500/40"
                            : "bg-cyan-500/15 text-cyan-300 ring-1 ring-cyan-500/30"
                      }`}
                    >
                      {hop.hop}
                    </span>
                    <div className="min-w-0">
                      <div className="font-mono text-xs font-semibold text-slate-200 truncate">
                        {hop.ip || "* (Timeout)"}
                      </div>
                      {hop.is_bottleneck && (
                        <div className="font-mono text-[10px] font-semibold text-amber-400">
                          MAIOR LATÊNCIA
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Barra visual */}
                  <div className="flex-1">
                    {hop.timed_out ? (
                      <div className="font-mono text-[11px] text-slate-500">
                        * &nbsp; * &nbsp; * &nbsp; Esgotado o tempo limite do salto
                      </div>
                    ) : (
                      <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800/90">
                        <div
                          className={`h-full rounded-full ${
                            hop.is_bottleneck
                              ? "bg-gradient-to-r from-amber-500 to-rose-500"
                              : hop.avg_ms !== null && hop.avg_ms < 40
                                ? "bg-emerald-400"
                                : "bg-cyan-400"
                          }`}
                          style={{ width: `${barPct}%` }}
                        />
                      </div>
                    )}
                  </div>

                  {/* Latências */}
                  <div className="flex items-center justify-between gap-3 sm:w-56 sm:justify-end font-mono text-xs shrink-0">
                    <span className="text-[11px] text-slate-500">
                      {hop.latencies_ms
                        .map((v) => (v === null ? "*" : `${v.toFixed(0)}ms`))
                        .join(" / ")}
                    </span>
                    <span
                      className={`w-16 text-right font-bold ${
                        hop.timed_out
                          ? "text-slate-600"
                          : hop.is_bottleneck
                            ? "text-amber-300"
                            : "text-emerald-400"
                      }`}
                    >
                      {hop.avg_ms !== null ? `${hop.avg_ms.toFixed(1)}ms` : "*"}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
