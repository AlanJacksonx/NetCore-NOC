from __future__ import annotations

from typing import Any, Literal, Optional
from pydantic import BaseModel, Field


# --- Monitoramento Contínuo ---

class PingPoint(BaseModel):
    timestamp: str
    latency_ms: Optional[float] = None
    ok: bool


class MonitorTargetState(BaseModel):
    id: str
    target: str
    label: str
    group_name: str = "Core"
    interval_seconds: int = 1
    protocol: Literal["icmp", "tcp", "http"] = "icmp"
    port: Optional[int] = None
    paused: bool = False
    status: Literal["online", "degraded", "offline", "paused", "initializing"] = "initializing"
    current_ms: Optional[float] = None
    min_ms: Optional[float] = None
    avg_ms: Optional[float] = None
    max_ms: Optional[float] = None
    jitter_ms: Optional[float] = None
    packet_loss_pct: float = 0.0
    sla_pct: float = 100.0
    mos_score: Optional[float] = None
    mos_label: Literal["Excelente", "Bom", "Regular", "Crítico", "N/A"] = "N/A"
    lag_spikes: int = 0
    burst_loss: bool = False
    gamer_grade: Literal["S", "A", "B", "C", "D", "N/A"] = "N/A"
    http_status_code: Optional[int] = None
    outages_count: int = 0
    downtime_seconds: float = 0.0
    sent: int = 0
    received: int = 0
    last_error: Optional[str] = None
    history: list[PingPoint] = Field(default_factory=list)


class AddTargetRequest(BaseModel):
    target: str = Field(..., min_length=1, max_length=253)
    label: Optional[str] = Field(default=None, max_length=64)
    group_name: str = Field(default="Core", max_length=40)
    interval_seconds: int = Field(default=1, ge=1, le=30)
    protocol: Literal["icmp", "tcp", "http"] = "icmp"
    port: Optional[int] = Field(default=None, ge=1, le=65535)


class BulkTargetsRequest(BaseModel):
    targets: list[str] = Field(..., min_length=1, max_length=100)
    group_name: str = Field(default="Importados", max_length=40)
    interval_seconds: int = Field(default=2, ge=1, le=30)


# --- Alertas & Incidentes (v2.0) ---

class AlertRules(BaseModel):
    latency_threshold_ms: float = Field(default=100.0, ge=10.0, le=5000.0)
    packet_loss_threshold_pct: float = Field(default=10.0, ge=1.0, le=100.0)
    offline_consecutive_failures: int = Field(default=3, ge=1, le=20)


class IncidentItem(BaseModel):
    id: int
    target_id: str
    target: str
    label: str
    event_type: Literal["offline", "degraded", "latency_spike", "recovered"]
    severity: Literal["critical", "warning", "info"]
    message: str
    started_at: str
    resolved_at: Optional[str] = None
    duration_seconds: Optional[float] = None
    acknowledged: bool = False


# --- Diagnóstico Sob Demanda ---

class DiagnosticTargetRequest(BaseModel):
    target: str = Field(..., min_length=1, max_length=253)


class PortScanRequest(BaseModel):
    target: str = Field(..., min_length=1, max_length=253)
    ports: list[int] = Field(
        default_factory=lambda: [21, 22, 23, 53, 80, 443, 3306, 3389, 5432, 8080, 8291, 8728]
    )
    timeout: float = Field(default=1.5, ge=0.2, le=10.0)


class FullDiagnosticRequest(BaseModel):
    target: str = Field(..., min_length=1, max_length=253)
    ports: list[int] = Field(
        default_factory=lambda: [21, 22, 23, 53, 80, 443, 3306, 3389, 5432, 8080, 8291, 8728]
    )
    port_timeout: float = Field(default=1.5, ge=0.2, le=10.0)
    auto_save: bool = True


class QuickPingResult(BaseModel):
    target: str
    sent: int
    received: int
    packet_loss_pct: float
    min_ms: Optional[float] = None
    avg_ms: Optional[float] = None
    max_ms: Optional[float] = None
    jitter_ms: Optional[float] = None
    samples: list[Optional[float]] = Field(default_factory=list)
    status: Literal["online", "degraded", "offline"]


class DnsResolverBenchmark(BaseModel):
    name: str
    ip: str
    latency_ms: Optional[float] = None
    answers: list[str] = Field(default_factory=list)
    ok: bool
    fastest: bool = False
    error: Optional[str] = None


class DnsDiagnosticResult(BaseModel):
    target: str
    is_ip: bool = False
    reverse_ptr: Optional[str] = None
    records: dict[str, list[str]] = Field(default_factory=dict)
    benchmarks: list[DnsResolverBenchmark] = Field(default_factory=list)
    fastest_resolver: Optional[str] = None
    error: Optional[str] = None


class PortScanItem(BaseModel):
    port: int
    service: str
    status: Literal["open", "closed", "timeout"]
    response_ms: Optional[float] = None


class PortScanResult(BaseModel):
    target: str
    resolved_ip: Optional[str] = None
    open_count: int
    total_scanned: int
    duration_ms: float
    ports: list[PortScanItem] = Field(default_factory=list)
    error: Optional[str] = None


class WhoisGeoResult(BaseModel):
    target: str
    resolved_ip: Optional[str] = None
    is_private: bool = False
    asn: Optional[str] = None
    as_name: Optional[str] = None
    org: Optional[str] = None
    isp: Optional[str] = None
    bgp_prefix: Optional[str] = None
    rir: Optional[str] = None
    country: Optional[str] = None
    country_code: Optional[str] = None
    region: Optional[str] = None
    city: Optional[str] = None
    timezone: Optional[str] = None
    lat: Optional[float] = None
    lon: Optional[float] = None
    source: Optional[str] = None
    error: Optional[str] = None


class TracerouteHop(BaseModel):
    hop: int
    ip: Optional[str] = None
    latencies_ms: list[Optional[float]] = Field(default_factory=list)
    avg_ms: Optional[float] = None
    max_ms: Optional[float] = None
    timed_out: bool = False
    is_bottleneck: bool = False
    raw: str = ""


class TracerouteResult(BaseModel):
    target: str
    resolved_ip: Optional[str] = None
    completed: bool = False
    total_hops: int = 0
    bottleneck_hop: Optional[int] = None
    duration_ms: float = 0.0
    hops: list[TracerouteHop] = Field(default_factory=list)
    error: Optional[str] = None


class SslCertInfo(BaseModel):
    valid: bool = False
    issuer: Optional[str] = None
    subject: Optional[str] = None
    not_before: Optional[str] = None
    not_after: Optional[str] = None
    days_remaining: Optional[int] = None
    expiring_soon: bool = False
    protocol: Optional[str] = None
    error: Optional[str] = None


class RedirectHop(BaseModel):
    status_code: int
    url: str


class SecurityHeaderCheck(BaseModel):
    name: str
    present: bool
    value: Optional[str] = None
    severity: Literal["ok", "warning", "info"] = "ok"
    recommendation: str = ""


class HttpSecurityResult(BaseModel):
    target: str
    url_tested: Optional[str] = None
    score: int = 0
    grade: Literal["A", "B", "C", "D", "F"] = "F"
    server_header: Optional[str] = None
    tls_version: Optional[str] = None
    ssl_days_remaining: Optional[int] = None
    ssl_expiring_soon: bool = False
    ssl_valid: bool = False
    headers: list[SecurityHeaderCheck] = Field(default_factory=list)
    error: Optional[str] = None


class MtuProbeStep(BaseModel):
    payload_bytes: int
    mtu_bytes: int
    ok: bool
    fragmented: bool = False


class PathMtuResult(BaseModel):
    target: str
    max_payload_bytes: Optional[int] = None
    mtu_bytes: Optional[int] = None
    classification: Literal["ethernet_1500", "pppoe_1492", "vpn_tunnel", "degraded", "failed"] = "failed"
    explanation: str = ""
    probes: list[MtuProbeStep] = Field(default_factory=list)
    duration_ms: float = 0.0
    error: Optional[str] = None


class HttpSslResult(BaseModel):
    target: str
    url_tested: Optional[str] = None
    final_url: Optional[str] = None
    status_code: Optional[int] = None
    ok: bool = False
    ttfb_ms: Optional[float] = None
    total_ms: Optional[float] = None
    server: Optional[str] = None
    content_type: Optional[str] = None
    redirects: list[RedirectHop] = Field(default_factory=list)
    ssl: Optional[SslCertInfo] = None
    error: Optional[str] = None


class FullDiagnosticReport(BaseModel):
    id: Optional[int] = None
    target: str
    created_at: str
    health_status: Literal["healthy", "degraded", "critical"]
    summary: str
    ping: Optional[QuickPingResult] = None
    dns: Optional[DnsDiagnosticResult] = None
    ports: Optional[PortScanResult] = None
    whois: Optional[WhoisGeoResult] = None
    traceroute: Optional[TracerouteResult] = None
    http_ssl: Optional[HttpSslResult] = None
    mtu: Optional[PathMtuResult] = None
    http_security: Optional[HttpSecurityResult] = None
    dns_hijack: Optional[dict[str, Any]] = None
    dns_audit: Optional[dict[str, Any]] = None
    dual_stack: Optional[dict[str, Any]] = None


# --- Histórico SQLite ---

class SaveDiagnosticRequest(BaseModel):
    target: str
    created_at: Optional[str] = None
    health_status: Literal["healthy", "degraded", "critical"] = "healthy"
    summary: str = ""
    payload: dict[str, Any]


class HistoryItemSummary(BaseModel):
    id: int
    target: str
    created_at: str
    health_status: str
    summary: str


class HistoryItemDetail(HistoryItemSummary):
    payload: dict[str, Any]


# --- Rede Local (LAN), Interfaces, ARP, OUI, WoL (v2.0) ---

class NetworkInterfaceInfo(BaseModel):
    name: str
    description: Optional[str] = None
    mac: Optional[str] = None
    ipv4: Optional[str] = None
    subnet_mask: Optional[str] = None
    cidr: Optional[str] = None
    ipv6: list[str] = Field(default_factory=list)
    gateway: Optional[str] = None
    dns_servers: list[str] = Field(default_factory=list)
    dhcp_enabled: Optional[bool] = None
    active: bool = False


class PublicIpNatInfo(BaseModel):
    public_ipv4: Optional[str] = None
    public_ipv6: Optional[str] = None
    dual_stack: bool = False
    local_ipv4: Optional[str] = None
    nat_status: Literal["public_direct", "nat_standard", "cgnat_detected", "unknown"] = "unknown"
    nat_explanation: str = ""


class LanInterfacesResponse(BaseModel):
    interfaces: list[NetworkInterfaceInfo] = Field(default_factory=list)
    default_cidr: Optional[str] = None
    public_info: PublicIpNatInfo


class LanScanRequest(BaseModel):
    cidr: Optional[str] = None


class LanDevice(BaseModel):
    ip: str
    mac: Optional[str] = None
    vendor: str = "Desconhecido"
    hostname: Optional[str] = None
    latency_ms: Optional[float] = None
    is_gateway: bool = False
    is_local: bool = False
    source: Literal["ping+arp", "arp", "ping"] = "ping+arp"


class LanScanResponse(BaseModel):
    cidr: str
    scanned_hosts: int
    found_count: int
    duration_ms: float
    devices: list[LanDevice] = Field(default_factory=list)
    error: Optional[str] = None


class WolRequest(BaseModel):
    mac: str = Field(..., min_length=12, max_length=23)
    broadcast: str = Field(default="255.255.255.255")
    port: int = Field(default=9, ge=1, le=65535)


class WolResponse(BaseModel):
    ok: bool
    mac: str
    broadcast: str
    port: int
    message: str
