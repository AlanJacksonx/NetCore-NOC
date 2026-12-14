import React, { useEffect, useRef, useState } from "react";
import { CornerDownLeft, Loader2, Terminal, Trash2 } from "lucide-react";
import { api } from "../services/api";

interface ConsoleEntry {
  id: string;
  command: string;
  output: string;
  ok: boolean;
  durationMs: number;
}

const QUICK_COMMANDS = [
  "help",
  "ping 1.1.1.1",
  "nslookup cloudflare.com",
  "whois 1.1.1.1",
  "ipconfig",
  "arp -a",
  "netstat -ano",
  "route print",
  "tracert 8.8.8.8",
];

function renderColorizedLine(line: string, idx: number): React.ReactNode {
  const lower = line.toLowerCase();
  if (
    lower.includes("erro") ||
    lower.includes("falha") ||
    lower.includes("timed out") ||
    lower.includes("esgotado") ||
    lower.includes("não permitido")
  ) {
    return (
      <div key={idx} className="text-rose-400">
        {line}
      </div>
    );
  }

  // Destaca IPs e latências (ms)
  const parts = line.split(/(\b\d{1,3}(?:\.\d{1,3}){3}\b|\b\d+(?:[.,]\d+)?\s?ms\b)/gi);
  return (
    <div key={idx} className="text-slate-300">
      {parts.map((part, i) => {
        if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(part)) {
          return (
            <span key={i} className="text-cyan-300 font-semibold">
              {part}
            </span>
          );
        }
        if (/^\d+(?:[.,]\d+)?\s?ms$/i.test(part)) {
          return (
            <span key={i} className="text-emerald-400 font-semibold">
              {part}
            </span>
          );
        }
        return <React.Fragment key={i}>{part}</React.Fragment>;
      })}
    </div>
  );
}

export const ConsoleView: React.FC = () => {
  const [input, setInput] = useState("");
  const [running, setRunning] = useState(false);
  const [entries, setEntries] = useState<ConsoleEntry[]>([
    {
      id: "welcome",
      command: "help",
      ok: true,
      durationMs: 0,
      output:
        "NetCore NOC v3.0 — Console Interativo Whitelisted (Seguro contra Command Injection)\n" +
        "Digite 'help' ou clique em um dos comandos rápidos acima para começar.",
    },
  ]);
  const [cmdHistory, setCmdHistory] = useState<string[]>([]);
  const [historyIdx, setHistoryIdx] = useState<number>(-1);

  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [entries]);

  const runCommand = async (raw: string) => {
    const cmd = raw.trim();
    if (!cmd || running) return;

    setCmdHistory((prev) => [cmd, ...prev.filter((c) => c !== cmd)].slice(0, 50));
    setHistoryIdx(-1);
    setInput("");

    if (cmd.toLowerCase() === "clear" || cmd.toLowerCase() === "cls") {
      setEntries([]);
      return;
    }

    setRunning(true);
    try {
      const res = await api.execConsole(cmd);
      if (res.output === "__CLEAR__") {
        setEntries([]);
      } else {
        setEntries((prev) => [
          ...prev,
          {
            id: `${Date.now()}-${Math.random()}`,
            command: res.command || cmd,
            output: res.output,
            ok: res.ok,
            durationMs: res.duration_ms,
          },
        ]);
      }
    } catch (err) {
      setEntries((prev) => [
        ...prev,
        {
          id: `${Date.now()}-${Math.random()}`,
          command: cmd,
          output: err instanceof Error ? err.message : "Erro ao executar comando.",
          ok: false,
          durationMs: 0,
        },
      ]);
    } finally {
      setRunning(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowUp") {
      e.preventDefault();
      if (cmdHistory.length === 0) return;
      const next = Math.min(cmdHistory.length - 1, historyIdx + 1);
      setHistoryIdx(next);
      setInput(cmdHistory[next]);
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      if (historyIdx <= 0) {
        setHistoryIdx(-1);
        setInput("");
      } else {
        const next = historyIdx - 1;
        setHistoryIdx(next);
        setInput(cmdHistory[next]);
      }
    }
  };

  return (
    <div className="space-y-4">
      {/* Chips de Comandos Rápidos */}
      <div className="noc-card rounded-2xl p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Comandos Rápidos:
            </span>
            {QUICK_COMMANDS.map((cmd) => (
              <button
                key={cmd}
                type="button"
                disabled={running}
                onClick={() => runCommand(cmd)}
                className="rounded-lg border border-slate-800 bg-slate-950/90 px-2.5 py-1 font-mono text-[11px] text-slate-300 transition hover:border-cyan-500/45 hover:text-cyan-300 disabled:opacity-40"
              >
                {cmd}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setEntries([])}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1 text-xs text-slate-400 hover:text-white"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Limpar
          </button>
        </div>
      </div>

      {/* Emulador de Terminal NOC */}
      <div className="noc-card noc-card-glow overflow-hidden rounded-2xl flex flex-col h-[580px]">
        <div className="flex items-center justify-between border-b border-slate-800 bg-slate-950/90 px-4 py-2.5">
          <div className="flex items-center gap-2 font-mono text-xs text-slate-300">
            <Terminal className="h-4 w-4 noc-accent-text" />
            <span>noc@netcore:~$ — Console Seguro Whitelisted</span>
          </div>
          <span className="font-mono text-[10px] text-slate-500">
            Use ↑ / ↓ para histórico de comandos
          </span>
        </div>

        <div className="flex-1 overflow-y-auto bg-black/50 p-4 font-mono text-xs leading-relaxed space-y-4">
          {entries.map((entry) => (
            <div key={entry.id} className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <span className="noc-accent-text font-bold">noc@netcore:~$</span>{" "}
                  <span className="text-white font-semibold">{entry.command}</span>
                </div>
                {entry.durationMs > 0 && (
                  <span className="text-[10px] text-slate-500">
                    {entry.durationMs.toFixed(0)}ms
                  </span>
                )}
              </div>
              <div className="whitespace-pre-wrap break-words pl-3 border-l-2 border-slate-800">
                {entry.output.split("\n").map((line, i) => renderColorizedLine(line, i))}
              </div>
            </div>
          ))}
          {running && (
            <div className="inline-flex items-center gap-2 text-cyan-300">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Executando comando...
            </div>
          )}
          <div ref={bottomRef} />
        </div>

        {/* Input do Prompt */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            runCommand(input);
          }}
          className="flex items-center gap-2 border-t border-slate-800 bg-slate-950 px-4 py-3 font-mono text-xs"
        >
          <span className="noc-accent-text font-bold shrink-0">noc@netcore:~$</span>
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            disabled={running}
            autoFocus
            placeholder="ping 1.1.1.1, whois google.com, tracert 8.8.8.8, arp -a, netstat -ano..."
            className="flex-1 bg-transparent text-slate-100 placeholder-slate-600 outline-none"
          />
          <button
            type="submit"
            disabled={running || !input.trim()}
            className="inline-flex items-center gap-1 rounded-lg border border-cyan-500/35 bg-cyan-500/15 px-3 py-1.5 text-xs font-bold text-cyan-300 hover:bg-cyan-500/25 disabled:opacity-40"
          >
            <CornerDownLeft className="h-3.5 w-3.5" />
            Executar
          </button>
        </form>
      </div>
    </div>
  );
};
