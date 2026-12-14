import React from "react";
import { ClipboardCopy, ShieldBan, X } from "lucide-react";

interface BlockIpModalProps {
  ip: string | null;
  onClose: () => void;
  onNotify: (type: "success" | "error" | "info", text: string) => void;
}

export const BlockIpModal: React.FC<BlockIpModalProps> = ({ ip, onClose, onNotify }) => {
  if (!ip) return null;

  const commands = [
    {
      platform: "Windows Firewall (PowerShell Admin)",
      cmd: `New-NetFirewallRule -DisplayName "NetCore Block ${ip}" -Direction Inbound -RemoteAddress ${ip} -Action Block`,
    },
    {
      platform: "MikroTik RouterOS",
      cmd: `/ip firewall address-list add list=netcore_block address=${ip}`,
    },
    {
      platform: "Linux (UFW)",
      cmd: `sudo ufw deny from ${ip}`,
    },
    {
      platform: "Linux (iptables)",
      cmd: `sudo iptables -A INPUT -s ${ip} -j DROP`,
    },
  ];

  const copyCmd = async (label: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      onNotify("success", `Comando ${label} copiado para a área de transferência!`);
    } catch {
      onNotify("error", "Não foi possível copiar automaticamente.");
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="noc-card noc-card-glow w-full max-w-2xl rounded-2xl p-5 space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-white/10 pb-3">
          <div className="flex items-center gap-2.5">
            <ShieldBan className="h-5 w-5 text-rose-400" />
            <div>
              <h3 className="text-sm font-bold text-white">
                Mitigação em 1 Clique — Bloquear IP{" "}
                <span className="font-mono text-rose-400">{ip}</span>
              </h3>
              <p className="text-[11px] text-slate-400">
                Comandos prontos de firewall para bloqueio imediato no host ou roteador de borda
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3">
          {commands.map((item) => (
            <div
              key={item.platform}
              className="rounded-xl border border-white/10 bg-black/60 p-3 space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-200">{item.platform}</span>
                <button
                  type="button"
                  onClick={() => copyCmd(item.platform, item.cmd)}
                  className="inline-flex items-center gap-1 rounded-lg border border-cyan-500/35 bg-cyan-500/10 px-2.5 py-1 text-[11px] font-semibold text-cyan-300 hover:bg-cyan-500/20"
                >
                  <ClipboardCopy className="h-3 w-3" />
                  Copiar
                </button>
              </div>
              <pre className="overflow-x-auto rounded-lg bg-black/70 p-2.5 font-mono text-[11px] text-emerald-300">
                {item.cmd}
              </pre>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
