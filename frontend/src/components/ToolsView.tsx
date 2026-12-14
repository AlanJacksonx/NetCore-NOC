import React, { useMemo, useState } from "react";
import { Binary, Calculator, Cpu, HardDriveDownload, Layers, Search } from "lucide-react";
import { api } from "../services/api";

function ipToInt(ip: string): number | null {
  const parts = ip.trim().split(".");
  if (parts.length !== 4) return null;
  let val = 0;
  for (const p of parts) {
    if (!/^\d+$/.test(p)) return null;
    const n = Number(p);
    if (n < 0 || n > 255) return null;
    val = (val << 8) | n;
  }
  return val >>> 0;
}

function intToIp(num: number): string {
  const u = num >>> 0;
  return `${(u >>> 24) & 255}.${(u >>> 16) & 255}.${(u >>> 8) & 255}.${u & 255}`;
}

function intToBinary32(num: number): string {
  return (num >>> 0).toString(2).padStart(32, "0");
}

function classifyIp(ipInt: number): { ipClass: string; ipType: string } {
  const first = (ipInt >>> 24) & 255;
  const second = (ipInt >>> 16) & 255;

  let ipClass = "Classe A";
  if (first >= 128 && first <= 191) ipClass = "Classe B";
  else if (first >= 192 && first <= 223) ipClass = "Classe C";
  else if (first >= 224 && first <= 239) ipClass = "Classe D (Multicast)";
  else if (first >= 240) ipClass = "Classe E (Reservada)";

  let ipType = "Público (Roteável na Internet)";
  if (first === 10) ipType = "Privado RFC 1918 (10.0.0.0/8)";
  else if (first === 172 && second >= 16 && second <= 31)
    ipType = "Privado RFC 1918 (172.16.0.0/12)";
  else if (first === 192 && second === 168) ipType = "Privado RFC 1918 (192.168.0.0/16)";
  else if (first === 100 && second >= 64 && second <= 127)
    ipType = "CGNAT RFC 6598 (100.64.0.0/10)";
  else if (first === 127) ipType = "Loopback (127.0.0.0/8)";
  else if (first === 169 && second === 254) ipType = "Link-Local APIPA (169.254.0.0/16)";

  return { ipClass, ipType };
}

function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "—";
  if (seconds < 1) return `${(seconds * 1000).toFixed(0)} ms`;
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  const parts: string[] = [];
  if (h > 0) parts.push(`${h}h`);
  if (m > 0 || h > 0) parts.push(`${m}m`);
  parts.push(`${s}s`);
  return parts.join(" ");
}

export const ToolsView: React.FC = () => {
  // 1. Calculadora CIDR & VLSM
  const [cidrInput, setCidrInput] = useState("192.168.10.0/24");
  const [subnetCount, setSubnetCount] = useState(4);

  // 2. Conversor de IP
  const [convIp, setConvIp] = useState("192.168.1.1");

  // 3. Consulta MAC / OUI
  const [macInput, setMacInput] = useState("D4:CA:6D:11:22:33");
  const [macResult, setMacResult] = useState<{ mac: string; vendor: string } | null>(null);
  const [loadingOui, setLoadingOui] = useState(false);

  // 4. Calculadora de Transferência
  const [fileSize, setFileSize] = useState(10);
  const [fileUnit, setFileUnit] = useState<"MB" | "GB" | "TB">("GB");
  const [speedMbps, setSpeedMbps] = useState(300);

  // 5. v6.0: Calculadora IPv6 (Expansão, RFC 5952 Comprimida, /48 /56 /64 e Tipo)
  const [ipv6Input, setIpv6Input] = useState("2001:db8:85a3::8a2e:370:7334/48");

  const ipv6Calc = useMemo(() => {
    const raw = ipv6Input.trim();
    const [addrPart, prefixPart] = raw.split("/");
    const prefix = prefixPart !== undefined ? Number(prefixPart) : 64;
    if (!addrPart || Number.isNaN(prefix) || prefix < 0 || prefix > 128) return null;

    // Expande "::"
    const sides = addrPart.split("::");
    if (sides.length > 2) return null;
    const left = sides[0] ? sides[0].split(":") : [];
    const right = sides.length === 2 && sides[1] ? sides[1].split(":") : [];
    const missing = 8 - (left.length + right.length);
    if ((sides.length === 1 && left.length !== 8) || missing < 0) return null;

    const groups = [...left, ...Array(sides.length === 2 ? missing : 0).fill("0"), ...right];
    if (groups.length !== 8 || groups.some((g) => !/^[0-9a-fA-F]{1,4}$/.test(g))) return null;

    const expanded = groups.map((g) => g.toLowerCase().padStart(4, "0")).join(":");

    // Forma comprimida RFC 5952
    const stripped = groups.map((g) => g.toLowerCase().replace(/^0+/, "") || "0");
    let bestStart = -1;
    let bestLen = 0;
    let curStart = -1;
    let curLen = 0;
    stripped.forEach((g, i) => {
      if (g === "0") {
        if (curStart === -1) curStart = i;
        curLen += 1;
        if (curLen > bestLen) {
          bestStart = curStart;
          bestLen = curLen;
        }
      } else {
        curStart = -1;
        curLen = 0;
      }
    });
    let compressed = stripped.join(":");
    if (bestLen >= 2) {
      const before = stripped.slice(0, bestStart).join(":");
      const after = stripped.slice(bestStart + bestLen).join(":");
      compressed = `${before}::${after}`;
    }

    // Classificação IPv6
    const firstGroup = parseInt(groups[0], 16);
    let ipType = "Global Unicast (2000::/3)";
    if (expanded === "0000:0000:0000:0000:0000:0000:0000:0001") ipType = "Loopback (::1/128)";
    else if (expanded === "0000:0000:0000:0000:0000:0000:0000:0000") ipType = "Unspecified (::/128)";
    else if ((firstGroup & 0xffc0) === 0xfe80) ipType = "Link-Local (fe80::/10)";
    else if ((firstGroup & 0xfe00) === 0xfc00) ipType = "Unique Local Address — ULA (fc00::/7)";
    else if ((firstGroup & 0xff00) === 0xff00) ipType = "Multicast (ff00::/8)";
    else if (groups[0].toLowerCase() === "2001" && groups[1].toLowerCase() === "db8")
      ipType = "Documentação RFC 3849 (2001:db8::/32)";

    const subnets64 =
      prefix <= 64 ? Math.pow(2, 64 - prefix).toLocaleString("pt-BR") : "0 (prefixo > /64)";

    return {
      expanded,
      compressed,
      prefix,
      ipType,
      subnets64,
    };
  }, [ipv6Input]);

  const cidrCalc = useMemo(() => {
    const raw = cidrInput.trim();
    const [ipStr, prefixStr] = raw.split("/");
    const ipInt = ipToInt(ipStr || "");
    const prefix = prefixStr !== undefined ? Number(prefixStr) : 24;
    if (ipInt === null || Number.isNaN(prefix) || prefix < 0 || prefix > 32) {
      return null;
    }

    const maskInt = prefix === 0 ? 0 : (~0 << (32 - prefix)) >>> 0;
    const wildcardInt = (~maskInt) >>> 0;
    const networkInt = (ipInt & maskInt) >>> 0;
    const broadcastInt = (networkInt | wildcardInt) >>> 0;
    const totalAddresses = Math.pow(2, 32 - prefix);
    const usableHosts =
      prefix === 32 ? 1 : prefix === 31 ? 2 : Math.max(0, totalAddresses - 2);
    const firstHost = prefix >= 31 ? networkInt : (networkInt + 1) >>> 0;
    const lastHost = prefix >= 31 ? broadcastInt : (broadcastInt - 1) >>> 0;
    const { ipClass, ipType } = classifyIp(networkInt);

    // Divisor de sub-redes
    const extraBits = Math.ceil(Math.log2(Math.max(1, subnetCount)));
    const newPrefix = prefix + extraBits;
    const subnets: {
      index: number;
      cidr: string;
      first: string;
      last: string;
      broadcast: string;
      hosts: number;
    }[] = [];

    if (newPrefix <= 32) {
      const actualCount = Math.min(64, Math.pow(2, extraBits));
      const step = Math.pow(2, 32 - newPrefix);
      const subHosts = newPrefix === 32 ? 1 : newPrefix === 31 ? 2 : Math.max(0, step - 2);
      for (let i = 0; i < actualCount; i++) {
        const net = (networkInt + i * step) >>> 0;
        const bcast = (net + step - 1) >>> 0;
        subnets.push({
          index: i + 1,
          cidr: `${intToIp(net)}/${newPrefix}`,
          first: intToIp(newPrefix >= 31 ? net : (net + 1) >>> 0),
          last: intToIp(newPrefix >= 31 ? bcast : (bcast - 1) >>> 0),
          broadcast: intToIp(bcast),
          hosts: subHosts,
        });
      }
    }

    return {
      ipStr,
      prefix,
      network: intToIp(networkInt),
      broadcast: intToIp(broadcastInt),
      mask: intToIp(maskInt),
      wildcard: intToIp(wildcardInt),
      firstHost: intToIp(firstHost),
      lastHost: intToIp(lastHost),
      totalAddresses,
      usableHosts,
      ipClass,
      ipType,
      binaryIp: intToBinary32(ipInt),
      binaryMask: intToBinary32(maskInt),
      subnets,
      newPrefix,
    };
  }, [cidrInput, subnetCount]);

  const ipConv = useMemo(() => {
    const n = ipToInt(convIp);
    if (n === null) return null;
    const bin = intToBinary32(n);
    const hex = "0x" + n.toString(16).toUpperCase().padStart(8, "0");
    return {
      integer: n,
      binary: `${bin.slice(0, 8)}.${bin.slice(8, 16)}.${bin.slice(16, 24)}.${bin.slice(24, 32)}`,
      hex,
    };
  }, [convIp]);

  const transferCalc = useMemo(() => {
    const mult = fileUnit === "TB" ? 1024 * 1024 : fileUnit === "GB" ? 1024 : 1;
    const totalMB = Math.max(0, fileSize) * mult;
    const totalMegabits = totalMB * 8;
    const effMbps = Math.max(0.1, speedMbps);
    const idealSec = totalMegabits / effMbps;
    const realSec = totalMegabits / (effMbps * 0.9); // ~10% overhead TCP/IP
    return {
      mbPerSec: (effMbps / 8).toFixed(2),
      ideal: formatDuration(idealSec),
      realistic: formatDuration(realSec),
    };
  }, [fileSize, fileUnit, speedMbps]);

  const handleOuiLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!macInput.trim()) return;
    setLoadingOui(true);
    try {
      const res = await api.lookupOui(macInput.trim());
      setMacResult(res);
    } catch {
      setMacResult({ mac: macInput, vendor: "Erro ao consultar OUI" });
    } finally {
      setLoadingOui(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* 1. Calculadora de Sub-redes IPv4 (CIDR & VLSM) */}
      <section className="noc-card noc-card-glow rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/80 pb-3">
          <div className="flex items-center gap-2">
            <Calculator className="h-4 w-4 text-cyan-400" />
            <h3 className="text-sm font-bold text-slate-100">
              Calculadora de Sub-redes IPv4 (CIDR &amp; VLSM)
            </h3>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {["192.168.10.0/24", "10.0.0.0/16", "100.64.0.0/10", "172.16.50.12/26"].map((ex) => (
              <button
                key={ex}
                type="button"
                onClick={() => setCidrInput(ex)}
                className="rounded-lg border border-slate-800 bg-slate-900 px-2 py-1 font-mono text-[11px] text-slate-300 hover:border-cyan-500/40 hover:text-cyan-300"
              >
                {ex}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <input
            type="text"
            value={cidrInput}
            onChange={(e) => setCidrInput(e.target.value)}
            placeholder="Ex: 192.168.10.0/24"
            className="w-full sm:w-72 rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 font-mono text-sm text-cyan-300 outline-none focus:border-cyan-400"
          />
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <Layers className="h-4 w-4 text-emerald-400" />
            <span>Dividir em sub-redes:</span>
            <select
              value={subnetCount}
              onChange={(e) => setSubnetCount(Number(e.target.value))}
              className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-200 outline-none focus:border-cyan-400"
            >
              {[2, 4, 8, 16, 32].map((n) => (
                <option key={n} value={n}>
                  {n} sub-redes
                </option>
              ))}
            </select>
          </div>
        </div>

        {!cidrCalc ? (
          <div className="rounded-xl border border-rose-500/30 bg-rose-950/20 p-3 font-mono text-xs text-rose-300">
            Formato CIDR inválido. Use IP/prefixo (ex: 192.168.10.0/24).
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              {[
                { label: "Endereço de Rede", val: `${cidrCalc.network}/${cidrCalc.prefix}`, accent: true },
                { label: "Broadcast", val: cidrCalc.broadcast },
                { label: "Máscara Decimal", val: cidrCalc.mask },
                { label: "Wildcard Mask", val: cidrCalc.wildcard },
                { label: "Primeiro Host", val: cidrCalc.firstHost },
                { label: "Último Host", val: cidrCalc.lastHost },
                {
                  label: "Hosts Utilizáveis",
                  val: `${cidrCalc.usableHosts.toLocaleString("pt-BR")} (total ${cidrCalc.totalAddresses.toLocaleString("pt-BR")})`,
                  accent: true,
                },
                { label: "Classe / Tipo", val: `${cidrCalc.ipClass} • ${cidrCalc.ipType}` },
              ].map((item) => (
                <div
                  key={item.label}
                  className="rounded-xl border border-slate-800/80 bg-slate-950/75 p-3"
                >
                  <div className="text-[10px] uppercase tracking-wider text-slate-500">
                    {item.label}
                  </div>
                  <div
                    className={`mt-1 font-mono text-xs font-semibold ${
                      item.accent ? "text-cyan-300" : "text-slate-200"
                    }`}
                  >
                    {item.val}
                  </div>
                </div>
              ))}
            </div>

            {/* Representação Binária (Bits de Rede vs Host) */}
            <div className="rounded-xl border border-slate-800/80 bg-slate-950/80 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <span className="font-semibold text-slate-300">
                  Representação Binária (32 bits)
                </span>
                <div className="flex items-center gap-3 font-mono text-[10px]">
                  <span className="text-cyan-400">■ Bits de Rede ({cidrCalc.prefix})</span>
                  <span className="text-emerald-400">■ Bits de Host ({32 - cidrCalc.prefix})</span>
                </div>
              </div>
              <div className="mt-2 font-mono text-xs sm:text-sm tracking-wider break-all">
                {cidrCalc.binaryIp.split("").map((bit, idx) => (
                  <React.Fragment key={idx}>
                    {idx > 0 && idx % 8 === 0 && <span className="text-slate-600 mx-1">.</span>}
                    <span className={idx < cidrCalc.prefix ? "text-cyan-400" : "text-emerald-400"}>
                      {bit}
                    </span>
                  </React.Fragment>
                ))}
              </div>
            </div>

            {/* Tabela de Subnetting */}
            {cidrCalc.subnets.length > 0 && (
              <div className="space-y-2">
                <div className="text-xs font-semibold text-slate-300">
                  Divisor de Sub-redes ({cidrCalc.subnets.length} blocos /{cidrCalc.newPrefix})
                </div>
                <div className="max-h-56 overflow-y-auto rounded-xl border border-slate-800">
                  <table className="w-full text-left font-mono text-xs">
                    <thead className="sticky top-0 bg-slate-950 text-[10px] uppercase tracking-wider text-slate-400">
                      <tr>
                        <th className="px-3 py-2">#</th>
                        <th className="px-3 py-2">Sub-rede (CIDR)</th>
                        <th className="px-3 py-2">Faixa de Hosts</th>
                        <th className="px-3 py-2">Broadcast</th>
                        <th className="px-3 py-2 text-right">Hosts</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60">
                      {cidrCalc.subnets.map((s) => (
                        <tr key={s.index} className="hover:bg-slate-900/50">
                          <td className="px-3 py-2 text-slate-500">{s.index}</td>
                          <td className="px-3 py-2 font-bold text-cyan-300">{s.cidr}</td>
                          <td className="px-3 py-2 text-slate-300">
                            {s.first} — {s.last}
                          </td>
                          <td className="px-3 py-2 text-slate-400">{s.broadcast}</td>
                          <td className="px-3 py-2 text-right text-emerald-400">
                            {s.hosts.toLocaleString("pt-BR")}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* 2. Conversor IP, Consulta MAC/OUI e Tempo de Transferência */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        {/* Conversor IP */}
        <section className="noc-card rounded-2xl p-5 space-y-3">
          <div className="flex items-center gap-2 border-b border-slate-800/80 pb-2.5">
            <Binary className="h-4 w-4 text-cyan-400" />
            <h3 className="text-sm font-semibold text-slate-100">Conversor de IPv4</h3>
          </div>
          <input
            type="text"
            value={convIp}
            onChange={(e) => setConvIp(e.target.value)}
            placeholder="Ex: 192.168.1.1"
            className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 font-mono text-xs text-cyan-300 outline-none focus:border-cyan-500/60"
          />
          {ipConv ? (
            <div className="space-y-2 font-mono text-xs">
              <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-2.5">
                <div className="text-[10px] text-slate-500">INTEIRO (32-BIT)</div>
                <div className="mt-0.5 text-slate-200">{ipConv.integer}</div>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-2.5">
                <div className="text-[10px] text-slate-500">HEXADECIMAL</div>
                <div className="mt-0.5 text-emerald-400">{ipConv.hex}</div>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-2.5">
                <div className="text-[10px] text-slate-500">BINÁRIO</div>
                <div className="mt-0.5 text-[11px] text-cyan-300 break-all">{ipConv.binary}</div>
              </div>
            </div>
          ) : (
            <div className="text-xs text-rose-400">IPv4 inválido.</div>
          )}
        </section>

        {/* Consulta MAC / OUI */}
        <section className="noc-card rounded-2xl p-5 space-y-3">
          <div className="flex items-center gap-2 border-b border-slate-800/80 pb-2.5">
            <Cpu className="h-4 w-4 text-emerald-400" />
            <h3 className="text-sm font-semibold text-slate-100">Consulta de Prefixo MAC (OUI)</h3>
          </div>
          <form onSubmit={handleOuiLookup} className="flex gap-2">
            <input
              type="text"
              value={macInput}
              onChange={(e) => setMacInput(e.target.value)}
              placeholder="AA:BB:CC:DD:EE:FF"
              className="flex-1 rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-200 outline-none focus:border-cyan-500/60"
            />
            <button
              type="submit"
              disabled={loadingOui}
              className="inline-flex items-center gap-1 rounded-xl bg-cyan-500 px-3 py-2 text-xs font-bold text-slate-950 hover:bg-cyan-400"
            >
              <Search className="h-3.5 w-3.5" />
              Buscar
            </button>
          </form>
          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3 font-mono text-xs">
            <div className="text-[10px] text-slate-500">FABRICANTE IDENTIFICADO</div>
            <div className="mt-1 text-sm font-bold text-emerald-400">
              {macResult ? macResult.vendor : "Clique em Buscar para identificar o fabricante."}
            </div>
            {macResult && (
              <div className="mt-1 text-[11px] text-slate-400">MAC: {macResult.mac}</div>
            )}
          </div>
        </section>

        {/* Calculadora de Tempo de Transferência */}
        <section className="noc-card rounded-2xl p-5 space-y-3">
          <div className="flex items-center gap-2 border-b border-slate-800/80 pb-2.5">
            <HardDriveDownload className="h-4 w-4 text-cyan-400" />
            <h3 className="text-sm font-semibold text-slate-100">
              Tempo de Transferência
            </h3>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-[10px] uppercase text-slate-500">Tamanho</label>
              <div className="mt-1 flex gap-1">
                <input
                  type="number"
                  min={0.1}
                  step={1}
                  value={fileSize}
                  onChange={(e) => setFileSize(Number(e.target.value) || 0)}
                  className="w-full rounded-xl border border-slate-800 bg-slate-950 px-2.5 py-1.5 font-mono text-xs text-slate-200 outline-none"
                />
                <select
                  value={fileUnit}
                  onChange={(e) => setFileUnit(e.target.value as "MB" | "GB" | "TB")}
                  className="rounded-xl border border-slate-800 bg-slate-950 px-2 py-1.5 font-mono text-xs text-cyan-300"
                >
                  <option value="MB">MB</option>
                  <option value="GB">GB</option>
                  <option value="TB">TB</option>
                </select>
              </div>
            </div>
            <div>
              <label className="text-[10px] uppercase text-slate-500">Velocidade (Mbps)</label>
              <input
                type="number"
                min={1}
                step={10}
                value={speedMbps}
                onChange={(e) => setSpeedMbps(Number(e.target.value) || 1)}
                className="mt-1 w-full rounded-xl border border-slate-800 bg-slate-950 px-2.5 py-1.5 font-mono text-xs text-emerald-300 outline-none"
              />
            </div>
          </div>

          <div className="space-y-1.5 rounded-xl border border-slate-800 bg-slate-950/70 p-3 font-mono text-xs">
            <div className="flex justify-between">
              <span className="text-slate-500">Taxa teórica:</span>
              <span className="text-slate-200">{transferCalc.mbPerSec} MB/s</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Tempo ideal (100%):</span>
              <span className="text-cyan-300 font-bold">{transferCalc.ideal}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Realista (90% TCP):</span>
              <span className="text-emerald-400 font-bold">{transferCalc.realistic}</span>
            </div>
          </div>
        </section>
      </div>

      {/* 3. Calculadora IPv6 (v6.0) */}
      <section className="noc-card rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 pb-3">
          <div className="flex items-center gap-2">
            <Calculator className="h-4 w-4 noc-accent-text" />
            <h3 className="text-sm font-bold text-slate-100">
              Calculadora IPv6 (Expansão, RFC 5952, Prefixos /48 /56 /64)
            </h3>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {["2001:db8:85a3::8a2e:370:7334/48", "fe80::1/64", "fc00::1/56", "2804:14d::1/56"].map(
              (ex) => (
                <button
                  key={ex}
                  type="button"
                  onClick={() => setIpv6Input(ex)}
                  className="rounded-lg border border-slate-800 bg-slate-900 px-2 py-1 font-mono text-[10px] text-slate-300 hover:text-cyan-300"
                >
                  {ex}
                </button>
              )
            )}
          </div>
        </div>

        <input
          type="text"
          value={ipv6Input}
          onChange={(e) => setIpv6Input(e.target.value)}
          placeholder="Ex: 2001:db8::1/48"
          className="w-full sm:w-96 rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 font-mono text-xs text-cyan-300 outline-none focus:border-cyan-400"
        />

        {!ipv6Calc ? (
          <div className="text-xs text-rose-400 font-mono">
            Endereço IPv6/prefixo inválido.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-4 font-mono text-xs">
            <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3 md:col-span-2">
              <div className="text-[10px] uppercase text-slate-500">Forma Expandida (128 bits)</div>
              <div className="mt-1 text-cyan-300 break-all">{ipv6Calc.expanded}</div>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
              <div className="text-[10px] uppercase text-slate-500">Comprimida (RFC 5952)</div>
              <div className="mt-1 text-emerald-400 break-all">
                {ipv6Calc.compressed}/{ipv6Calc.prefix}
              </div>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
              <div className="text-[10px] uppercase text-slate-500">Total de Sub-redes /64</div>
              <div className="mt-1 text-white font-bold">{ipv6Calc.subnets64}</div>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3 md:col-span-2 lg:col-span-4">
              <div className="text-[10px] uppercase text-slate-500">Tipo de Endereço IPv6</div>
              <div className="mt-1 font-sans text-xs font-semibold text-slate-200">
                {ipv6Calc.ipType}
              </div>
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
