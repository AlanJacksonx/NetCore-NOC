import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  Cpu,
  Globe,
  Loader2,
  Network,
  Power,
  Radar,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Stethoscope,
  Wifi,
} from "lucide-react";
import { api } from "../services/api";
import { LanDevice, LanInterfacesResponse, LanScanResponse, WanHistoryResponse } from "../types/network";

interface LanScannerViewProps {
  onAddToMonitor: (ip: string, label?: string) => void;
  onScanPortsTarget: (ip: string) => void;
  onDevicesDiscovered?: (devices: LanDevice[]) => void;
  onNotify: (type: "success" | "error" | "info", text: string) => void;
}

export const LanScannerView: React.FC<LanScannerViewProps> = ({
  onAddToMonitor,
  onScanPortsTarget,
  onDevicesDiscovered,
  onNotify,
}) => {
  const [lanInfo, setLanInfo] = useState<LanInterfacesResponse | null>(null);
  const [wanHistory, setWanHistory] = useState<WanHistoryResponse | null>(null);
  const [loadingIfaces, setLoadingIfaces] = useState(false);

  const [cidrInput, setCidrInput] = useState("");
  const [scanning, setScanning] = useState(false);
  const [scanResult, setScanResult] = useState<LanScanResponse | null>(null);
  const [deviceFilter, setDeviceFilter] = useState("");

  const [customWolMac, setCustomWolMac] = useState("");
  const [sendingWol, setSendingWol] = useState<string | null>(null);

  const loadInterfaces = useCallback(async () => {
    setLoadingIfaces(true);
    try {
      const data = await api.getLanInterfaces();
      setLanInfo(data);
      if (data.default_cidr && !cidrInput) {
        setCidrInput(data.default_cidr);
      }
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "Erro ao listar interfaces locais.");
    } finally {
      setLoadingIfaces(false);
    }
  }, [cidrInput, onNotify]);

  useEffect(() => {
    loadInterfaces();
    api.getWanHistory().then(setWanHistory).catch(() => {});
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const handleScan = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setScanning(true);
    try {
      const res = await api.scanLan(cidrInput.trim() || undefined);
      setScanResult(res);
      if (res.devices?.length) {
        onDevicesDiscovered?.(res.devices);
      }
      if (res.error) {
        onNotify("error", res.error);
      } else {
        onNotify(
          "success",
          `Scan concluído em ${(res.duration_ms / 1000).toFixed(1)}s: ${res.found_count} dispositivo(s) encontrado(s) em ${res.cidr}.`
        );
      }
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "Falha no scanner de rede local.");
    } finally {
      setScanning(false);
    }
  };

  const handleWol = async (mac: string) => {
    const clean = mac.trim();
    if (!clean) return;
    setSendingWol(clean);
    try {
      const res = await api.sendWol(clean);
      onNotify("success", res.message);
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "Falha ao enviar Wake-on-LAN.");
    } finally {
      setSendingWol(null);
    }
  };

  const filteredDevices = useMemo(() => {
    if (!scanResult) return [];
    const term = deviceFilter.trim().toLowerCase();
    if (!term) return scanResult.devices;
    return scanResult.devices.filter(
      (d) =>
        d.ip.toLowerCase().includes(term) ||
        (d.mac || "").toLowerCase().includes(term) ||
        d.vendor.toLowerCase().includes(term) ||
        (d.hostname || "").toLowerCase().includes(term)
    );
  }, [scanResult, deviceFilter]);

  const pub = lanInfo?.public_info;

  return (
    <div className="space-y-6">
      {/* IP Público Dual-Stack & Detector de CGNAT / NAT */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="noc-card rounded-2xl p-4">
          <div className="flex items-center justify-between text-[11px] uppercase tracking-wider text-slate-400">
            <span>IP Público IPv4</span>
            <Globe className="h-4 w-4 text-cyan-400" />
          </div>
          <div className="mt-2 font-mono text-lg font-bold text-cyan-300">
            {loadingIfaces && !pub ? "Consultando..." : pub?.public_ipv4 || "Indisponível"}
          </div>
          <div className="mt-1 font-mono text-[11px] text-slate-500">
            IP Local: {pub?.local_ipv4 || "—"}
          </div>
        </div>

        <div className="noc-card rounded-2xl p-4">
          <div className="flex items-center justify-between text-[11px] uppercase tracking-wider text-slate-400">
            <span>IP Público IPv6 (Dual-Stack)</span>
            <Wifi className="h-4 w-4 text-emerald-400" />
          </div>
          <div className="mt-2 font-mono text-sm font-bold text-slate-100 truncate">
            {loadingIfaces && !pub ? "Consultando..." : pub?.public_ipv6 || "Apenas IPv4"}
          </div>
          <div className="mt-1.5">
            <span
              className={`rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold ${
                pub?.dual_stack
                  ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                  : "border-slate-700 bg-slate-800/70 text-slate-400"
              }`}
            >
              {pub?.dual_stack ? "DUAL-STACK ATIVO" : "IPv4 ONLY"}
            </span>
          </div>
        </div>

        <div className="noc-card rounded-2xl p-4">
          <div className="flex items-center justify-between text-[11px] uppercase tracking-wider text-slate-400">
            <span>Detector de CGNAT / NAT</span>
            {pub?.nat_status === "cgnat_detected" ? (
              <ShieldAlert className="h-4 w-4 text-amber-400" />
            ) : (
              <ShieldCheck className="h-4 w-4 text-emerald-400" />
            )}
          </div>
          <div className="mt-2 flex items-center gap-2">
            <span
              className={`rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-bold ${
                pub?.nat_status === "cgnat_detected"
                  ? "border-amber-500/40 bg-amber-500/15 text-amber-300"
                  : pub?.nat_status === "public_direct"
                    ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                    : "border-cyan-500/30 bg-cyan-500/10 text-cyan-300"
              }`}
            >
              {pub?.nat_status === "cgnat_detected"
                ? "CGNAT DETECTADO"
                : pub?.nat_status === "public_direct"
                  ? "IP PÚBLICO DIRETO"
                  : pub?.nat_status === "nat_standard"
                    ? "NAT PADRÃO"
                    : "VERIFICANDO"}
            </span>
          </div>
          <p className="mt-1.5 text-[11px] leading-relaxed text-slate-400">
            {pub?.nat_explanation || "Analisando interfaces locais e endereço WAN..."}
          </p>
        </div>
      </div>

      {/* Histórico de Mudanças de IP Público (WAN Tracker v5.0) */}
      {wanHistory && wanHistory.history.length > 0 && (
        <div className="noc-card rounded-2xl p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-300">
              Histórico de IP Público (WAN Tracker — SQLite)
            </span>
            <button
              type="button"
              onClick={() => api.checkWanNow().then(setWanHistory).catch(() => {})}
              className="rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1 text-[11px] text-cyan-300 hover:border-cyan-500/40"
            >
              Verificar Agora
            </button>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3 font-mono text-xs">
            {wanHistory.history.slice(0, 6).map((row) => (
              <div
                key={row.id}
                className="rounded-xl border border-slate-800 bg-slate-950/70 px-3 py-2 flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="font-bold text-cyan-300 truncate">{row.public_ipv4 || "—"}</div>
                  <div className="text-[10px] text-slate-500 truncate">
                    {row.changed && row.previous_ipv4
                      ? `Troca: ${row.previous_ipv4} → ${row.public_ipv4}`
                      : row.isp || row.asn || "WAN"}
                  </div>
                </div>
                <span className="text-[10px] text-slate-500 shrink-0">
                  {new Date(row.checked_at).toLocaleDateString("pt-BR")}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Interfaces de Rede Locais */}
      <div className="noc-card rounded-2xl p-5">
        <div className="flex items-center justify-between border-b border-slate-800/80 pb-3">
          <div className="flex items-center gap-2">
            <Network className="h-4 w-4 text-cyan-400" />
            <h3 className="text-sm font-semibold text-slate-100">
              Interfaces de Rede Locais (ipconfig /all)
            </h3>
          </div>
          <button
            type="button"
            onClick={loadInterfaces}
            disabled={loadingIfaces}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-cyan-300 hover:border-cyan-500/40 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loadingIfaces ? "animate-spin" : ""}`} />
            Atualizar Interfaces
          </button>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {(lanInfo?.interfaces || [])
            .filter((i) => i.active || i.mac)
            .slice(0, 9)
            .map((iface) => (
              <div
                key={iface.name}
                className={`rounded-xl border p-3.5 text-xs ${
                  iface.active
                    ? "border-cyan-500/30 bg-slate-950/80"
                    : "border-slate-800/70 bg-slate-950/40 opacity-70"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-100 truncate" title={iface.name}>
                    {iface.name}
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 font-mono text-[9px] font-bold ${
                      iface.active
                        ? "bg-emerald-500/15 text-emerald-300"
                        : "bg-slate-800 text-slate-500"
                    }`}
                  >
                    {iface.active ? "ATIVA" : "INATIVA"}
                  </span>
                </div>
                {iface.description && (
                  <p className="mt-0.5 text-[11px] text-slate-500 truncate">{iface.description}</p>
                )}
                <div className="mt-2.5 space-y-1 font-mono text-[11px]">
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500">IPv4:</span>
                    <span className="text-cyan-300">{iface.ipv4 || "—"}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500">Máscara / CIDR:</span>
                    <span className="text-slate-300">{iface.cidr || iface.subnet_mask || "—"}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500">Gateway:</span>
                    <span className="text-emerald-300">{iface.gateway || "—"}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500">MAC:</span>
                    <span className="text-slate-300">{iface.mac || "—"}</span>
                  </div>
                  {iface.dns_servers.length > 0 && (
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-500">DNS:</span>
                      <span className="text-slate-300 truncate">
                        {iface.dns_servers.slice(0, 2).join(", ")}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            ))}
        </div>
      </div>

      {/* Scanner de Sub-rede /24 + Wake-on-LAN */}
      <div className="noc-card noc-card-glow rounded-2xl p-5 space-y-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <form onSubmit={handleScan} className="flex flex-1 flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-2">
              <Radar className="h-4 w-4 text-emerald-400" />
              <span className="text-sm font-semibold text-slate-100">Scanner LAN (/24)</span>
            </div>
            <input
              type="text"
              value={cidrInput}
              onChange={(e) => setCidrInput(e.target.value)}
              placeholder="Sub-rede CIDR (ex: 192.168.1.0/24)"
              className="w-56 rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 font-mono text-xs text-slate-100 outline-none focus:border-cyan-400"
            />
            <button
              type="submit"
              disabled={scanning}
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-cyan-500 to-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 transition hover:brightness-110 disabled:opacity-50"
            >
              {scanning ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Radar className="h-3.5 w-3.5" />}
              {scanning ? "Escaneando Sub-rede..." : "Escanear Rede Local"}
            </button>
          </form>

          {/* Wake-on-LAN manual */}
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={customWolMac}
              onChange={(e) => setCustomWolMac(e.target.value)}
              placeholder="MAC para WoL (AA:BB:CC:DD:EE:FF)"
              className="w-56 rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-200 outline-none focus:border-emerald-500/60"
            />
            <button
              type="button"
              onClick={() => handleWol(customWolMac)}
              disabled={!customWolMac.trim() || sendingWol !== null}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-40"
            >
              <Power className="h-3.5 w-3.5" />
              Enviar WoL
            </button>
          </div>
        </div>

        {/* Filtro + Tabela de Dispositivos */}
        {scanResult && (
          <div className="space-y-3 border-t border-slate-800/80 pt-4">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-3 font-mono text-xs text-slate-400">
                <span>
                  Sub-rede: <strong className="text-cyan-300">{scanResult.cidr}</strong>
                </span>
                <span>
                  Encontrados: <strong className="text-emerald-400">{scanResult.found_count}</strong>
                </span>
                <span>
                  Tempo: <strong className="text-slate-200">{(scanResult.duration_ms / 1000).toFixed(1)}s</strong>
                </span>
              </div>

              <div className="relative w-full sm:w-72">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
                <input
                  type="text"
                  value={deviceFilter}
                  onChange={(e) => setDeviceFilter(e.target.value)}
                  placeholder="Filtrar por IP, MAC, fabricante..."
                  className="w-full rounded-xl border border-slate-800 bg-slate-950 py-1.5 pl-9 pr-3 text-xs text-slate-200 outline-none focus:border-cyan-500/60"
                />
              </div>
            </div>

            <div className="overflow-x-auto rounded-xl border border-slate-800">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-800 bg-slate-950 font-mono text-[10px] uppercase tracking-wider text-slate-400">
                  <tr>
                    <th className="px-3 py-2.5">IP</th>
                    <th className="px-3 py-2.5">Hostname</th>
                    <th className="px-3 py-2.5">Endereço MAC</th>
                    <th className="px-3 py-2.5">Fabricante (OUI)</th>
                    <th className="px-3 py-2.5 text-right">Latência</th>
                    <th className="px-3 py-2.5 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {filteredDevices.map((dev) => (
                    <tr key={dev.ip} className="hover:bg-slate-900/50">
                      <td className="px-3 py-2.5 font-mono font-semibold text-cyan-300">
                        <div className="flex items-center gap-1.5">
                          <span>{dev.ip}</span>
                          {dev.is_gateway && (
                            <span className="rounded bg-cyan-500/20 px-1.5 py-0.5 text-[9px] font-bold text-cyan-300">
                              GW
                            </span>
                          )}
                          {dev.is_local && (
                            <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[9px] font-bold text-emerald-300">
                              LOCAL
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 font-mono text-slate-300">
                        {dev.hostname || "—"}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-slate-300">{dev.mac || "—"}</td>
                      <td className="px-3 py-2.5">
                        <span className="inline-flex items-center gap-1.5 text-slate-200">
                          <Cpu className="h-3 w-3 text-slate-500" />
                          {dev.vendor}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-emerald-400">
                        {dev.latency_ms !== null ? `${dev.latency_ms.toFixed(1)} ms` : "ARP"}
                      </td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onAddToMonitor(dev.ip, dev.hostname || dev.vendor)}
                            title="Pingar no Monitor Ao Vivo"
                            className="inline-flex items-center gap-1 rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-2 py-1 text-[11px] font-medium text-cyan-300 hover:bg-cyan-500/20"
                          >
                            <Activity className="h-3 w-3" />
                            Monitorar
                          </button>
                          <button
                            type="button"
                            onClick={() => onScanPortsTarget(dev.ip)}
                            title="Escanear Portas no Diagnóstico Completo"
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] font-medium text-slate-300 hover:border-slate-500 hover:text-white"
                          >
                            <Stethoscope className="h-3 w-3" />
                            Portas
                          </button>
                          {dev.mac && (
                            <button
                              type="button"
                              onClick={() => handleWol(dev.mac!)}
                              disabled={sendingWol === dev.mac}
                              title="Enviar Wake-on-LAN (Magic Packet UDP porta 9)"
                              className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2 py-1 text-[11px] font-medium text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-40"
                            >
                              <Power className="h-3 w-3" />
                              WoL
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
