export interface PingPoint {
  timestamp: string;
  latency_ms: number | null;
  ok: boolean;
}

export type TargetStatus = "online" | "degraded" | "offline" | "paused" | "initializing";

export interface MonitorTargetState {
  id: string;
  target: string;
  label: string;
  group_name: string;
  interval_seconds: number;
  protocol?: "icmp" | "tcp" | "http";
  port?: number | null;
  paused: boolean;
  status: TargetStatus;
  current_ms: number | null;
  min_ms: number | null;
  avg_ms: number | null;
  max_ms: number | null;
  jitter_ms: number | null;
  packet_loss_pct: number;
  sla_pct: number;
  mos_score?: number | null;
  mos_label?: "Excelente" | "Bom" | "Regular" | "Crítico" | "N/A";
  lag_spikes?: number;
  burst_loss?: boolean;
  gamer_grade?: "S" | "A" | "B" | "C" | "D" | "N/A";
  http_status_code?: number | null;
  outages_count: number;
  downtime_seconds: number;
  sent: number;
  received: number;
  last_error: string | null;
  history: PingPoint[];
}

export interface AlertRules {
  latency_threshold_ms: number;
  packet_loss_threshold_pct: number;
  offline_consecutive_failures: number;
}

export interface IncidentItem {
  id: number;
  target_id: string;
  target: string;
  label: string;
  event_type: "offline" | "degraded" | "latency_spike" | "recovered";
  severity: "critical" | "warning" | "info";
  message: string;
  started_at: string;
  resolved_at: string | null;
  duration_seconds: number | null;
  acknowledged: boolean;
}

export interface MonitorSnapshot {
  type: "monitor_update";
  timestamp: string;
  rules?: AlertRules;
  global_mos?: number | null;
  targets: MonitorTargetState[];
}

export interface IncidentWsEvent {
  type: "incident_event";
  incident: IncidentItem;
}

export interface QuickPingResult {
  target: string;
  sent: number;
  received: number;
  packet_loss_pct: number;
  min_ms: number | null;
  avg_ms: number | null;
  max_ms: number | null;
  jitter_ms: number | null;
  samples: (number | null)[];
  status: "online" | "degraded" | "offline";
}

export interface DnsResolverBenchmark {
  name: string;
  ip: string;
  latency_ms: number | null;
  answers: string[];
  ok: boolean;
  fastest: boolean;
  error: string | null;
}

export interface DnsDiagnosticResult {
  target: string;
  is_ip: boolean;
  reverse_ptr: string | null;
  records: Record<string, string[]>;
  benchmarks: DnsResolverBenchmark[];
  fastest_resolver: string | null;
  error: string | null;
}

export interface PortScanItem {
  port: number;
  service: string;
  status: "open" | "closed" | "timeout";
  response_ms: number | null;
}

export interface PortScanResult {
  target: string;
  resolved_ip: string | null;
  open_count: number;
  total_scanned: number;
  duration_ms: number;
  ports: PortScanItem[];
  error: string | null;
}

export interface WhoisGeoResult {
  target: string;
  resolved_ip: string | null;
  is_private: boolean;
  asn: string | null;
  as_name: string | null;
  org: string | null;
  isp: string | null;
  bgp_prefix?: string | null;
  rir?: string | null;
  country: string | null;
  country_code: string | null;
  region: string | null;
  city: string | null;
  timezone: string | null;
  lat: number | null;
  lon: number | null;
  source: string | null;
  error: string | null;
}

export interface TracerouteHop {
  hop: number;
  ip: string | null;
  latencies_ms: (number | null)[];
  avg_ms: number | null;
  max_ms: number | null;
  timed_out: boolean;
  is_bottleneck: boolean;
  raw: string;
}

export interface TracerouteResult {
  target: string;
  resolved_ip: string | null;
  completed: boolean;
  total_hops: number;
  bottleneck_hop: number | null;
  duration_ms: number;
  hops: TracerouteHop[];
  error: string | null;
}

export interface SslCertInfo {
  valid: boolean;
  issuer: string | null;
  subject: string | null;
  not_before: string | null;
  not_after: string | null;
  days_remaining: number | null;
  expiring_soon?: boolean;
  protocol: string | null;
  error: string | null;
}

export interface RedirectHop {
  status_code: number;
  url: string;
}

export interface HttpSslResult {
  target: string;
  url_tested: string | null;
  final_url: string | null;
  status_code: number | null;
  ok: boolean;
  ttfb_ms: number | null;
  total_ms: number | null;
  server: string | null;
  content_type: string | null;
  redirects: RedirectHop[];
  ssl: SslCertInfo | null;
  error: string | null;
}

export interface MtuProbeStep {
  payload_bytes: number;
  mtu_bytes: number;
  ok: boolean;
  fragmented: boolean;
}

export interface PathMtuResult {
  target: string;
  max_payload_bytes: number | null;
  mtu_bytes: number | null;
  classification: "ethernet_1500" | "pppoe_1492" | "vpn_tunnel" | "degraded" | "failed";
  explanation: string;
  probes: MtuProbeStep[];
  duration_ms: number;
  error: string | null;
}

export interface SecurityHeaderCheck {
  name: string;
  present: boolean;
  value: string | null;
  severity: "ok" | "warning" | "info";
  recommendation: string;
}

export interface HttpSecurityResult {
  target: string;
  url_tested: string | null;
  score: number;
  grade: "A" | "B" | "C" | "D" | "F";
  server_header: string | null;
  tls_version: string | null;
  ssl_days_remaining: number | null;
  ssl_expiring_soon: boolean;
  ssl_valid: boolean;
  headers: SecurityHeaderCheck[];
  error: string | null;
}

export type HealthStatus = "healthy" | "degraded" | "critical";

export interface DnsHijackResult {
  target: string;
  is_ip: boolean;
  status: "clean" | "clean_cdn" | "suspicious" | "hijacked" | "inconclusive" | "skipped";
  verdict: string;
  local_ips: string[];
  local_ms?: number | null;
  local_error?: string | null;
  cloudflare_doh_ips: string[];
  cloudflare_doh_ms?: number | null;
  cloudflare_doh_error?: string | null;
  google_doh_ips: string[];
  google_doh_ms?: number | null;
  google_doh_error?: string | null;
}

export interface CloudGameItem {
  name: string;
  host: string;
  category: string;
  avg_ms: number | null;
  min_ms: number | null;
  jitter_ms?: number | null;
  loss_pct?: number;
  lag_spikes?: number;
  burst_loss?: boolean;
  gamer_grade?: "S" | "A" | "B" | "C" | "D";
  quality: "competitive" | "good" | "high" | "offline";
  quality_label: string;
  ok: boolean;
}

export interface StunProbeRow {
  server: string;
  mapped_ip: string | null;
  mapped_port: number | null;
  rtt_ms: number | null;
  ok: boolean;
  error?: string;
}

export interface StunNatTestResult {
  ok: boolean;
  nat_type: "open" | "moderate" | "strict" | "blocked";
  nat_label: string;
  local_ip: string;
  local_port: number;
  mapped_ip: string | null;
  mapped_port: number | null;
  cgnat_suspected: boolean;
  gaming_impact: string;
  probes: StunProbeRow[];
}

export interface DualStackFamilyResult {
  supported: boolean;
  ip: string | null;
  latency_ms: number | null;
  error: string | null;
}

export interface DualStackResult {
  target: string;
  dual_stack: boolean;
  winner: "ipv4" | "ipv6" | "tie" | "ipv4_only" | "ipv6_only" | "none";
  summary: string;
  ipv4: DualStackFamilyResult;
  ipv6: DualStackFamilyResult;
}

export interface CloudGamesMatrixResponse {
  duration_ms: number;
  total: number;
  online: number;
  items: CloudGameItem[];
}

export interface WanHistoryRecord {
  id: number;
  public_ipv4: string | null;
  public_ipv6: string | null;
  previous_ipv4: string | null;
  asn: string | null;
  isp: string | null;
  changed: boolean;
  checked_at: string;
}

export interface WanHistoryResponse {
  current: WanHistoryRecord | null;
  changed: boolean;
  history: WanHistoryRecord[];
  error: string | null;
}

export interface DnsAuditResolverRow {
  name: string;
  resolver_ip: string;
  ok: boolean;
  latency_ms: number | null;
  ips: string[];
  error: string | null;
}

export interface DnsAuditResult {
  target: string;
  is_ip: boolean;
  propagated: boolean;
  propagation_pct: number;
  propagation_summary: string;
  resolvers: DnsAuditResolverRow[];
  email_security: {
    status: "protected" | "partial" | "vulnerable";
    score: number;
    verdict: string;
    mx_records: string[];
    spf_present: boolean;
    spf_record: string | null;
    dmarc_present: boolean;
    dmarc_policy: string | null;
    dmarc_record: string | null;
  } | null;
}

export interface FullDiagnosticReport {
  id?: number | null;
  target: string;
  created_at: string;
  health_status: HealthStatus;
  summary: string;
  ping?: QuickPingResult | null;
  dns?: DnsDiagnosticResult | null;
  ports?: PortScanResult | null;
  whois?: WhoisGeoResult | null;
  traceroute?: TracerouteResult | null;
  http_ssl?: HttpSslResult | null;
  mtu?: PathMtuResult | null;
  http_security?: HttpSecurityResult | null;
  dns_hijack?: DnsHijackResult | null;
  dns_audit?: DnsAuditResult | null;
  dual_stack?: DualStackResult | null;
}

export interface HistoryItemSummary {
  id: number;
  target: string;
  created_at: string;
  health_status: HealthStatus;
  summary: string;
}

export interface HistoryItemDetail extends HistoryItemSummary {
  payload: FullDiagnosticReport;
}

// --- MTR Ao Vivo (v2.0) ---

export interface MtrHopRow {
  hop: number;
  ip: string | null;
  loss_pct: number;
  sent: number;
  received: number;
  last_ms: number | null;
  avg_ms: number | null;
  best_ms: number | null;
  worst_ms: number | null;
  jitter_ms: number | null;
  stdev_ms: number | null;
  is_bottleneck: boolean;
}

export interface MtrAnalysis {
  kind: "initializing" | "real_loss" | "icmp_rate_limit" | "healthy";
  title: string;
  detail: string;
}

// --- Rede Local (LAN) (v2.0) ---

export interface NetworkInterfaceInfo {
  name: string;
  description: string | null;
  mac: string | null;
  ipv4: string | null;
  subnet_mask: string | null;
  cidr: string | null;
  ipv6: string[];
  gateway: string | null;
  dns_servers: string[];
  dhcp_enabled: boolean | null;
  active: boolean;
}

export interface PublicIpNatInfo {
  public_ipv4: string | null;
  public_ipv6: string | null;
  dual_stack: boolean;
  local_ipv4: string | null;
  nat_status: "public_direct" | "nat_standard" | "cgnat_detected" | "unknown";
  nat_explanation: string;
}

export interface LanInterfacesResponse {
  interfaces: NetworkInterfaceInfo[];
  default_cidr: string | null;
  public_info: PublicIpNatInfo;
}

export interface LanDevice {
  ip: string;
  mac: string | null;
  vendor: string;
  hostname: string | null;
  latency_ms: number | null;
  is_gateway: boolean;
  is_local: boolean;
  source: "ping+arp" | "arp" | "ping";
}

export interface LanScanResponse {
  cidr: string;
  scanned_hosts: number;
  found_count: number;
  duration_ms: number;
  devices: LanDevice[];
  error: string | null;
}

export interface WolResponse {
  ok: boolean;
  mac: string;
  broadcast: string;
  port: number;
  message: string;
}
