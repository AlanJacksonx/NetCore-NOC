import React, { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { api, WatchlistItem } from "../services/api";

interface WatchlistViewProps {
  onNotify: (type: "success" | "error" | "info", text: string) => void;
}

export const WatchlistView: React.FC<WatchlistViewProps> = ({ onNotify }) => {
  const [items, setItems] = useState<WatchlistItem[]>([]);
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [checking, setChecking] = useState(false);
  const [adding, setAdding] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await api.listWatchlist();
      setItems(data);
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "Erro ao carregar Watchlist.");
    }
  }, [onNotify]);

  useEffect(() => {
    load();
  }, [load]);

  const handleCheckAll = async () => {
    setChecking(true);
    try {
      const updated = await api.checkWatchlist();
      setItems(updated);
      onNotify("success", `Watchlist verificada (${updated.length} serviços).`);
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "Erro ao verificar serviços.");
    } finally {
      setChecking(false);
    }
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !url.trim()) return;
    setAdding(true);
    try {
      const created = await api.addWatchlist(name.trim(), url.trim());
      setItems((prev) => [...prev, created]);
      setName("");
      setUrl("");
      onNotify("success", `Serviço '${created.name}' adicionado e verificado.`);
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "Erro ao adicionar serviço.");
    } finally {
      setAdding(false);
    }
  };

  const handleDelete = async (id: number, label: string) => {
    try {
      await api.deleteWatchlist(id);
      setItems((prev) => prev.filter((i) => i.id !== id));
      onNotify("info", `Serviço '${label}' removido da Watchlist.`);
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "Erro ao remover serviço.");
    }
  };

  return (
    <div className="space-y-6">
      {/* Formulário Adicionar Serviço + Botão Checar Todos */}
      <div className="noc-card noc-card-glow rounded-2xl p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <form onSubmit={handleAdd} className="flex flex-1 flex-wrap items-center gap-2.5">
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Nome do serviço (ex: API Produção)"
              className="w-48 rounded-xl border border-slate-800 bg-slate-950 px-3.5 py-2 text-xs text-slate-100 outline-none focus:border-cyan-500/60"
            />
            <input
              type="text"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="URL (ex: https://meu-sistema.com.br)"
              className="min-w-[240px] flex-1 rounded-xl border border-slate-800 bg-slate-950 px-3.5 py-2 font-mono text-xs text-cyan-300 outline-none focus:border-cyan-500/60"
            />
            <button
              type="submit"
              disabled={adding || !name.trim() || !url.trim()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-cyan-400 disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5" />
              {adding ? "Verificando..." : "Adicionar Serviço"}
            </button>
          </form>

          <button
            type="button"
            onClick={handleCheckAll}
            disabled={checking}
            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-4 py-2 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${checking ? "animate-spin" : ""}`} />
            {checking ? "Verificando todos..." : "Verificar Todos Agora"}
          </button>
        </div>
      </div>

      {/* Cards de Serviços Estilo Statuspage */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {items.map((item) => {
          const sslWarning =
            item.ssl_days_remaining !== null && item.ssl_days_remaining < 30;
          const bars = Array.from({ length: 30 }, (_, idx) => {
            const offset = 30 - item.history.length;
            if (idx < offset) return null;
            return item.history[idx - offset];
          });

          return (
            <div key={item.id} className="noc-card rounded-2xl p-5 space-y-3.5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    {item.total_checks === 0 ? (
                      <span className="h-2.5 w-2.5 rounded-full bg-slate-500" />
                    ) : item.last_ok ? (
                      <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
                    ) : (
                      <AlertTriangle className="h-4 w-4 text-rose-400 shrink-0" />
                    )}
                    <h4 className="text-sm font-bold text-slate-100 truncate">{item.name}</h4>
                    {item.last_status_code && (
                      <span
                        className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-bold ${
                          item.last_ok
                            ? "bg-emerald-500/15 text-emerald-300"
                            : "bg-rose-500/15 text-rose-300"
                        }`}
                      >
                        HTTP {item.last_status_code}
                      </span>
                    )}
                  </div>
                  <a
                    href={item.url}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-0.5 inline-flex items-center gap-1 font-mono text-[11px] text-slate-400 hover:text-cyan-300"
                  >
                    {item.url}
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>

                <div className="flex items-center gap-2">
                  <span className="font-mono text-sm font-bold text-emerald-400">
                    {item.uptime_pct.toFixed(1)}%
                  </span>
                  <button
                    type="button"
                    onClick={() => handleDelete(item.id, item.name)}
                    className="rounded-lg border border-slate-800 bg-slate-900 p-1.5 text-slate-400 hover:border-rose-500/40 hover:text-rose-400"
                    title="Remover serviço"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {/* Barrinhas de Histórico de Uptime (estilo Statuspage) */}
              <div className="space-y-1">
                <div className="flex items-center gap-1 h-7">
                  {bars.map((pt, idx) => (
                    <div
                      key={idx}
                      title={
                        pt
                          ? `${new Date(pt.timestamp).toLocaleTimeString("pt-BR")} — ${pt.ok ? "OK" : "FALHA"} (${pt.latency_ms ?? "—"}ms)`
                          : "Sem dados"
                      }
                      className={`flex-1 h-full rounded-sm transition ${
                        !pt
                          ? "bg-slate-800/60"
                          : pt.ok
                            ? "bg-emerald-500/80 hover:bg-emerald-400"
                            : "bg-rose-500/85 hover:bg-rose-400"
                      }`}
                    />
                  ))}
                </div>
                <div className="flex items-center justify-between font-mono text-[10px] text-slate-500">
                  <span>Últimos 30 checks ({item.total_checks} total)</span>
                  <span>
                    Resposta:{" "}
                    <strong className="text-cyan-300">
                      {item.last_latency_ms !== null ? `${item.last_latency_ms.toFixed(0)}ms` : "—"}
                    </strong>
                  </span>
                </div>
              </div>

              {/* Rodapé SSL */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-2.5 text-xs">
                <div className="flex items-center gap-1.5">
                  <ShieldCheck
                    className={`h-3.5 w-3.5 ${
                      sslWarning
                        ? "text-rose-400"
                        : item.ssl_valid
                          ? "text-emerald-400"
                          : "text-slate-500"
                    }`}
                  />
                  {item.ssl_days_remaining !== null ? (
                    <span
                      className={`font-mono text-[11px] font-semibold ${
                        sslWarning ? "text-rose-300" : "text-slate-300"
                      }`}
                    >
                      {sslWarning
                        ? `ALERTA SSL: expira em ${item.ssl_days_remaining} dias!`
                        : `SSL válido (${item.ssl_days_remaining} dias restantes)`}
                    </span>
                  ) : (
                    <span className="font-mono text-[11px] text-slate-500">
                      SSL não verificado
                    </span>
                  )}
                </div>
                <span className="font-mono text-[10px] text-slate-500">
                  {item.last_checked_at
                    ? `Check: ${new Date(item.last_checked_at).toLocaleTimeString("pt-BR")}`
                    : "Aguardando 1º check"}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
