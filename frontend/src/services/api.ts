import {
  AlertRules,
  CloudGamesMatrixResponse,
  DnsAuditResult,
  DnsDiagnosticResult,
  DnsHijackResult,
  DualStackResult,
  FullDiagnosticReport,
  HealthStatus,
  HistoryItemDetail,
  HistoryItemSummary,
  HttpSecurityResult,
  HttpSslResult,
  IncidentItem,
  LanInterfacesResponse,
  LanScanResponse,
  MonitorSnapshot,
  MonitorTargetState,
  PathMtuResult,
  PortScanResult,
  QuickPingResult,
  StunNatTestResult,
  TracerouteResult,
  WanHistoryResponse,
  WhoisGeoResult,
  WolResponse,
} from "../types/network";

const API_BASE = import.meta.env.VITE_API_BASE || "";
const DIRECT_BACKEND_WS_HOST = "127.0.0.1:8000";

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: {
      "Content-Type": "application/json",
      ...(options?.headers || {}),
    },
    ...options,
  });

  if (!res.ok) {
    let detail = `Erro HTTP ${res.status}`;
    try {
      const data = await res.json();
      if (data?.detail) detail = data.detail;
    } catch {
      // ignora erro de parse
    }
    throw new Error(detail);
  }
  return res.json() as Promise<T>;
}

function buildWsUrl(path: string, directBackend = false): string {
  const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
  const host = directBackend ? DIRECT_BACKEND_WS_HOST : window.location.host;
  return `${proto}//${host}${path}`;
}

export interface ResilientWsCallbacks {
  onOpen?: (ws: WebSocket) => void;
  onMessage: (event: MessageEvent, ws: WebSocket) => void;
  onStatusChange?: (status: "connected" | "reconnecting" | "disconnected") => void;
  onError?: (reason: string) => void;
  onClose?: (event: CloseEvent) => void;
}

/**
 * Classe central ResilientWebSocket (v4.0):
 * - Exponential Backoff (1s -> 2s -> 4s -> 8s -> 16s -> máx 30s)
 * - Limite de tentativas (sem console storm infinito) + reconnectNow() manual
 * - Fallback automático para ws://127.0.0.1:8000 se proxy falhar antes de abrir
 * - Cleanup estrito no unmount (zero vazamento de sockets)
 */
export class ResilientWebSocket {
  private path: string;
  private callbacks: ResilientWsCallbacks;
  private autoReconnect: boolean;
  private maxRetries: number;
  private ws: WebSocket | null = null;
  private retryTimer: number | null = null;
  private closedByUser = false;
  private retryCount = 0;
  private triedDirectFallback = false;
  private openedAtLeastOnce = false;

  constructor(
    path: string,
    callbacks: ResilientWsCallbacks,
    options?: { autoReconnect?: boolean; maxRetries?: number }
  ) {
    this.path = path;
    this.callbacks = callbacks;
    this.autoReconnect = options?.autoReconnect ?? false;
    this.maxRetries = options?.maxRetries ?? 5;
    this.connect(false);
  }

  private connect(directBackend: boolean): void {
    if (this.closedByUser) return;
    this.clearTimer();
    this.callbacks.onStatusChange?.("reconnecting");

    let openedThisSocket = false;
    const url = buildWsUrl(this.path, directBackend);
    const socket = new WebSocket(url);
    this.ws = socket;

    socket.onopen = () => {
      if (this.closedByUser) {
        socket.close();
        return;
      }
      openedThisSocket = true;
      this.openedAtLeastOnce = true;
      this.retryCount = 0;
      this.triedDirectFallback = false;
      this.callbacks.onStatusChange?.("connected");
      this.callbacks.onOpen?.(socket);
    };

    socket.onmessage = (evt) => {
      if (this.closedByUser) return;
      this.callbacks.onMessage(evt, socket);
    };

    socket.onerror = () => {
      // Detalhes tratados no onclose sem poluir console com retries síncronos
    };

    socket.onclose = (evt) => {
      if (this.closedByUser) return;
      this.ws = null;

      // Se nunca abriu via proxy Vite, tenta 1 vez direto no backend 127.0.0.1:8000
      if (!openedThisSocket && !directBackend && !this.triedDirectFallback) {
        this.triedDirectFallback = true;
        this.connect(true);
        return;
      }

      if (!this.autoReconnect) {
        this.callbacks.onStatusChange?.("disconnected");
        if (!this.openedAtLeastOnce) {
          const reason = evt.reason
            ? `${evt.reason} (código ${evt.code})`
            : `Conexão WebSocket encerrada antes de iniciar (código ${evt.code}). Verifique se o backend v4.0 está rodando na porta 8000.`;
          this.callbacks.onError?.(reason);
        }
        this.callbacks.onClose?.(evt);
        return;
      }

      // Exponential Backoff com limite de tentativas
      if (this.retryCount >= this.maxRetries) {
        this.callbacks.onStatusChange?.("disconnected");
        this.callbacks.onError?.(
          `Limite de ${this.maxRetries} tentativas de reconexão atingido. Clique em Reconectar.`
        );
        this.callbacks.onClose?.(evt);
        return;
      }

      const delayMs = Math.min(30000, 1000 * Math.pow(2, this.retryCount));
      this.retryCount += 1;
      this.triedDirectFallback = false;
      this.callbacks.onStatusChange?.("reconnecting");
      this.retryTimer = window.setTimeout(() => this.connect(false), delayMs);
    };
  }

  public reconnectNow(): void {
    this.closedByUser = false;
    this.retryCount = 0;
    this.triedDirectFallback = false;
    this.closeSocketOnly();
    this.connect(false);
  }

  public send(data: string): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(data);
    }
  }

  private clearTimer(): void {
    if (this.retryTimer !== null) {
      window.clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
  }

  private closeSocketOnly(): void {
    this.clearTimer();
    if (this.ws) {
      try {
        this.ws.onopen = null;
        this.ws.onmessage = null;
        this.ws.onerror = null;
        this.ws.onclose = null;
        if (this.ws.readyState === WebSocket.OPEN) {
          this.ws.send("stop");
        }
        this.ws.close();
      } catch {
        // ignora
      }
      this.ws = null;
    }
  }

  public close(): void {
    this.closedByUser = true;
    this.closeSocketOnly();
  }
}

export function openResilientWebSocket(
  path: string,
  callbacks: ResilientWsCallbacks,
  options?: { autoReconnect?: boolean; maxRetries?: number }
): ResilientWebSocket {
  return new ResilientWebSocket(path, callbacks, options);
}

export function getMtrWebSocketPath(target: string): string {
  return `/ws/mtr?target=${encodeURIComponent(target)}`;
}

export function getSpeedtestWebSocketPath(pingTarget = "1.1.1.1"): string {
  return `/ws/speedtest?ping_target=${encodeURIComponent(pingTarget)}`;
}

export function getTrafficWebSocketPath(iface = "ALL"): string {
  return `/ws/traffic?interface=${encodeURIComponent(iface)}`;
}

export interface HealthResponse {
  status: string;
  service: string;
  version?: string;
  routes?: string[];
}

export interface ActiveConnectionItem {
  proto: string;
  local_ip: string;
  local_port: number | null;
  remote_ip: string;
  remote_port: number | null;
  state: string;
  pid: number;
  process: string;
}

export interface ActiveConnectionsResponse {
  summary: {
    total: number;
    established: number;
    listening: number;
    time_wait: number;
  };
  connections: ActiveConnectionItem[];
}

export interface WatchlistCheckPoint {
  timestamp: string;
  ok: boolean;
  latency_ms: number | null;
  status_code: number | null;
}

export interface WatchlistItem {
  id: number;
  name: string;
  url: string;
  total_checks: number;
  ok_checks: number;
  uptime_pct: number;
  last_status_code: number | null;
  last_ok: boolean;
  last_latency_ms: number | null;
  last_checked_at: string | null;
  ssl_valid: boolean | null;
  ssl_days_remaining: number | null;
  ssl_issuer: string | null;
  last_error: string | null;
  history: WatchlistCheckPoint[];
}

export interface ConsoleExecResponse {
  ok: boolean;
  command: string;
  output: string;
  duration_ms: number;
}

export const api = {
  getHealth: () => request<HealthResponse>("/api/health"),

  // Monitoramento
  getMonitorState: () => request<MonitorSnapshot>("/api/monitor/state"),
  addTarget: (
    target: string,
    label?: string,
    group_name = "Core",
    interval_seconds = 1,
    protocol: "icmp" | "tcp" | "http" = "icmp",
    port?: number | null
  ) =>
    request<MonitorTargetState>("/api/monitor/targets", {
      method: "POST",
      body: JSON.stringify({
        target,
        label: label || undefined,
        group_name,
        interval_seconds,
        protocol,
        port: port || null,
      }),
    }),
  addTargetsBulk: (targets: string[], group_name = "Importados", interval_seconds = 2) =>
    request<{ added_count: number; skipped_count: number }>("/api/monitor/targets/bulk", {
      method: "POST",
      body: JSON.stringify({ targets, group_name, interval_seconds }),
    }),
  addGatewayTarget: () =>
    request<MonitorTargetState>("/api/monitor/add-gateway", { method: "POST" }),
  removeTarget: (id: string) =>
    request<{ deleted: boolean }>(`/api/monitor/targets/${id}`, { method: "DELETE" }),
  toggleTarget: (id: string) =>
    request<MonitorTargetState>(`/api/monitor/targets/${id}/toggle`, { method: "POST" }),
  clearTarget: (id: string) =>
    request<MonitorTargetState>(`/api/monitor/targets/${id}/clear`, { method: "POST" }),
  pauseAll: () => request("/api/monitor/pause-all", { method: "POST" }),
  resumeAll: () => request("/api/monitor/resume-all", { method: "POST" }),
  clearAll: () => request("/api/monitor/clear-all", { method: "POST" }),

  // Alertas & Incidentes
  getAlertRules: () => request<AlertRules>("/api/alerts/rules"),
  updateAlertRules: (rules: AlertRules) =>
    request<AlertRules>("/api/alerts/rules", {
      method: "PUT",
      body: JSON.stringify(rules),
    }),
  listIncidents: (limit = 100) => request<IncidentItem[]>(`/api/incidents?limit=${limit}`),
  ackIncidents: () => request<{ acknowledged: boolean }>("/api/incidents/ack", { method: "POST" }),
  clearIncidents: () => request<{ cleared: boolean }>("/api/incidents", { method: "DELETE" }),

  // Rede Local (LAN)
  getLanInterfaces: () => request<LanInterfacesResponse>("/api/lan/interfaces"),
  scanLan: (cidr?: string) =>
    request<LanScanResponse>("/api/lan/scan", {
      method: "POST",
      body: JSON.stringify({ cidr: cidr || null }),
    }),
  sendWol: (mac: string, broadcast = "255.255.255.255", port = 9) =>
    request<WolResponse>("/api/lan/wol", {
      method: "POST",
      body: JSON.stringify({ mac, broadcast, port }),
    }),
  lookupOui: (mac: string) =>
    request<{ mac: string; vendor: string }>(`/api/tools/oui/${encodeURIComponent(mac)}`),

  // Tráfego, Conexões, Watchlist & Console
  getTrafficInterfaces: () => request<{ interfaces: string[] }>("/api/system/traffic/interfaces"),
  getTrafficSnapshot: () =>
    request<{ rx_mbps: number; tx_mbps: number; rx_kbps: number; tx_kbps: number }>(
      "/api/system/traffic/snapshot"
    ),
  getConnections: (state?: string, search?: string) => {
    const params = new URLSearchParams();
    if (state && state !== "ALL") params.set("state", state);
    if (search) params.set("search", search);
    const qs = params.toString();
    return request<ActiveConnectionsResponse>(`/api/system/connections${qs ? `?${qs}` : ""}`);
  },
  listWatchlist: () => request<WatchlistItem[]>("/api/watchlist"),
  addWatchlist: (name: string, url: string) =>
    request<WatchlistItem>("/api/watchlist", {
      method: "POST",
      body: JSON.stringify({ name, url }),
    }),
  checkWatchlist: () => request<WatchlistItem[]>("/api/watchlist/check", { method: "POST" }),
  deleteWatchlist: (id: number) =>
    request<{ deleted: boolean }>(`/api/watchlist/${id}`, { method: "DELETE" }),
  execConsole: (command: string) =>
    request<ConsoleExecResponse>("/api/console/exec", {
      method: "POST",
      body: JSON.stringify({ command }),
    }),

  // v4.0: Cloud & Games, DNS Hijack, Backup/Restore
  runCloudGamesMatrix: () =>
    request<CloudGamesMatrixResponse>("/api/diagnostics/cloud-games", { method: "POST" }),
  runGamingNatTest: () =>
    request<StunNatTestResult>("/api/gaming/nat-test", { method: "POST" }),
  runDualStack: (target: string) =>
    request<DualStackResult>("/api/diagnostics/dual-stack", {
      method: "POST",
      body: JSON.stringify({ target }),
    }),
  runDnsHijack: (target: string) =>
    request<DnsHijackResult>("/api/diagnostics/dns-hijack", {
      method: "POST",
      body: JSON.stringify({ target }),
    }),
  runDnsAudit: (target: string) =>
    request<DnsAuditResult>("/api/diagnostics/dns-audit", {
      method: "POST",
      body: JSON.stringify({ target }),
    }),
  getWanHistory: () => request<WanHistoryResponse>("/api/wan/history"),
  checkWanNow: () => request<WanHistoryResponse>("/api/wan/check", { method: "POST" }),
  exportConfig: () => request<Record<string, unknown>>("/api/config/export"),
  importConfig: (payload: Record<string, unknown>) =>
    request<{ ok: boolean; imported_targets: number; imported_watchlist: number }>(
      "/api/config/import",
      {
        method: "POST",
        body: JSON.stringify(payload),
      }
    ),

  // Diagnósticos individuais
  runPing: (target: string) =>
    request<QuickPingResult>("/api/diagnostics/ping", {
      method: "POST",
      body: JSON.stringify({ target }),
    }),
  runDns: (target: string) =>
    request<DnsDiagnosticResult>("/api/diagnostics/dns", {
      method: "POST",
      body: JSON.stringify({ target }),
    }),
  runPorts: (target: string, ports: number[], timeout = 1.5) =>
    request<PortScanResult>("/api/diagnostics/ports", {
      method: "POST",
      body: JSON.stringify({ target, ports, timeout }),
    }),
  runWhois: (target: string) =>
    request<WhoisGeoResult>("/api/diagnostics/whois", {
      method: "POST",
      body: JSON.stringify({ target }),
    }),
  runTraceroute: (target: string) =>
    request<TracerouteResult>("/api/diagnostics/traceroute", {
      method: "POST",
      body: JSON.stringify({ target }),
    }),
  runHttpSsl: (target: string) =>
    request<HttpSslResult>("/api/diagnostics/http-ssl", {
      method: "POST",
      body: JSON.stringify({ target }),
    }),
  runMtu: (target: string) =>
    request<PathMtuResult>("/api/diagnostics/mtu", {
      method: "POST",
      body: JSON.stringify({ target }),
    }),
  runHttpSecurity: (target: string) =>
    request<HttpSecurityResult>("/api/diagnostics/http-security", {
      method: "POST",
      body: JSON.stringify({ target }),
    }),

  // Histórico SQLite
  listHistory: (search?: string, date?: string) => {
    const params = new URLSearchParams();
    if (search) params.set("search", search);
    if (date) params.set("date", date);
    const qs = params.toString();
    return request<HistoryItemSummary[]>(`/api/history${qs ? `?${qs}` : ""}`);
  },
  saveHistory: (data: {
    target: string;
    created_at: string;
    health_status: HealthStatus;
    summary: string;
    payload: FullDiagnosticReport;
  }) =>
    request<HistoryItemSummary>("/api/history", {
      method: "POST",
      body: JSON.stringify(data),
    }),
  getHistoryItem: (id: number) => request<HistoryItemDetail>(`/api/history/${id}`),
  deleteHistoryItem: (id: number) =>
    request<{ deleted: boolean }>(`/api/history/${id}`, { method: "DELETE" }),
};
