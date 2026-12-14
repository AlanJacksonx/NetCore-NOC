import React, { useCallback, useEffect, useState } from "react";
import {
  Calendar,
  Download,
  ExternalLink,
  History,
  RefreshCw,
  Search,
  Trash2,
} from "lucide-react";
import { api } from "../services/api";
import { FullDiagnosticReport, HealthStatus, HistoryItemSummary } from "../types/network";
import { downloadMarkdownFile } from "../utils/markdownReport";

interface HistoryViewProps {
  onOpenReport: (report: FullDiagnosticReport) => void;
  onNotify: (type: "success" | "error" | "info", text: string) => void;
}

function getHealthBadge(status: HealthStatus) {
  switch (status) {
    case "healthy":
      return {
        label: "SAUDÁVEL",
        cls: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
      };
    case "degraded":
      return {
        label: "DEGRADADO",
        cls: "border-amber-500/30 bg-amber-500/10 text-amber-300",
      };
    case "critical":
      return {
        label: "CRÍTICO",
        cls: "border-rose-500/30 bg-rose-500/10 text-rose-300",
      };
  }
}

export const HistoryView: React.FC<HistoryViewProps> = ({ onOpenReport, onNotify }) => {
  const [items, setItems] = useState<HistoryItemSummary[]>([]);
  const [search, setSearch] = useState("");
  const [dateFilter, setDateFilter] = useState("");
  const [loading, setLoading] = useState(false);
  const [loadingId, setLoadingId] = useState<number | null>(null);

  const fetchHistory = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.listHistory(search.trim() || undefined, dateFilter || undefined);
      setItems(data);
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "Erro ao carregar histórico.");
    } finally {
      setLoading(false);
    }
  }, [search, dateFilter, onNotify]);

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchHistory();
    }, 200);
    return () => clearTimeout(timer);
  }, [fetchHistory]);

  const handleOpen = async (id: number) => {
    setLoadingId(id);
    try {
      const detail = await api.getHistoryItem(id);
      onOpenReport({ ...detail.payload, id: detail.id });
      onNotify("info", `Diagnóstico #${detail.id} (${detail.target}) carregado na tela.`);
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "Erro ao abrir diagnóstico.");
    } finally {
      setLoadingId(null);
    }
  };

  const handleDownload = async (id: number) => {
    setLoadingId(id);
    try {
      const detail = await api.getHistoryItem(id);
      downloadMarkdownFile({ ...detail.payload, id: detail.id });
      onNotify("success", `Relatório Markdown do diagnóstico #${detail.id} baixado.`);
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "Erro ao gerar Markdown.");
    } finally {
      setLoadingId(null);
    }
  };

  const handleDelete = async (id: number, target: string) => {
    try {
      await api.deleteHistoryItem(id);
      setItems((prev) => prev.filter((item) => item.id !== id));
      onNotify("info", `Diagnóstico #${id} (${target}) removido do histórico.`);
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "Erro ao excluir registro.");
    }
  };

  return (
    <div className="space-y-5">
      {/* Barra de Busca e Filtros */}
      <div className="noc-card rounded-2xl p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por alvo (IP/domínio) ou resumo..."
              className="w-full rounded-xl border border-slate-800 bg-slate-950/90 py-2 pl-10 pr-3.5 text-sm text-slate-100 placeholder-slate-500 outline-none transition focus:border-cyan-500/60"
            />
          </div>
          <div className="relative">
            <Calendar className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
            <input
              type="date"
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
              className="rounded-xl border border-slate-800 bg-slate-950/90 py-2 pl-9 pr-3 font-mono text-sm text-slate-200 outline-none transition focus:border-cyan-500/60"
            />
          </div>
          {(search || dateFilter) && (
            <button
              type="button"
              onClick={() => {
                setSearch("");
                setDateFilter("");
              }}
              className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-300 hover:text-white"
            >
              Limpar Filtros
            </button>
          )}
          <button
            type="button"
            onClick={fetchHistory}
            disabled={loading}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-cyan-500/30 bg-cyan-500/10 px-3.5 py-2 text-xs font-semibold text-cyan-300 transition hover:bg-cyan-500/20 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Atualizar
          </button>
        </div>
      </div>

      {/* Lista de Registros */}
      <div className="noc-card overflow-hidden rounded-2xl">
        {items.length === 0 ? (
          <div className="p-12 text-center">
            <History className="mx-auto h-10 w-10 text-slate-600" />
            <p className="mt-3 text-sm font-medium text-slate-300">
              {loading
                ? "Carregando histórico SQLite..."
                : "Nenhum diagnóstico salvo encontrado."}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Execute um diagnóstico na aba &quot;Diagnóstico Completo&quot; para salvar
              automaticamente em <span className="font-mono">diagnostics.db</span>.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-800 bg-slate-950/60 text-[11px] uppercase tracking-wider text-slate-400">
                <tr>
                  <th className="px-4 py-3 font-semibold">ID</th>
                  <th className="px-4 py-3 font-semibold">Alvo</th>
                  <th className="px-4 py-3 font-semibold">Saúde</th>
                  <th className="px-4 py-3 font-semibold">Data / Hora</th>
                  <th className="px-4 py-3 font-semibold">Resumo Técnico</th>
                  <th className="px-4 py-3 text-right font-semibold">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {items.map((item) => {
                  const badge = getHealthBadge(item.health_status);
                  let formattedDate = item.created_at;
                  try {
                    formattedDate = new Date(item.created_at).toLocaleString("pt-BR", {
                      dateStyle: "short",
                      timeStyle: "medium",
                    });
                  } catch {
                    // mantém original
                  }

                  return (
                    <tr
                      key={item.id}
                      className="transition hover:bg-slate-900/50"
                    >
                      <td className="px-4 py-3.5 font-mono text-xs text-slate-500">
                        #{item.id}
                      </td>
                      <td className="px-4 py-3.5 font-mono text-sm font-semibold text-cyan-300">
                        {item.target}
                      </td>
                      <td className="px-4 py-3.5">
                        <span
                          className={`inline-flex rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold tracking-wider ${badge.cls}`}
                        >
                          {badge.label}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 font-mono text-xs text-slate-400 whitespace-nowrap">
                        {formattedDate}
                      </td>
                      <td className="px-4 py-3.5 text-xs text-slate-300 max-w-md truncate">
                        {item.summary || "—"}
                      </td>
                      <td className="px-4 py-3.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleOpen(item.id)}
                            disabled={loadingId === item.id}
                            className="inline-flex items-center gap-1 rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-1.5 text-xs font-semibold text-cyan-300 transition hover:bg-cyan-500/20 disabled:opacity-50"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                            Reabrir
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDownload(item.id)}
                            disabled={loadingId === item.id}
                            title="Baixar relatório .md"
                            className="rounded-lg border border-slate-700 bg-slate-900 p-1.5 text-slate-300 transition hover:border-slate-500 hover:text-white"
                          >
                            <Download className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(item.id, item.target)}
                            title="Excluir registro"
                            className="rounded-lg border border-slate-800 bg-slate-900 p-1.5 text-slate-400 transition hover:border-rose-500/40 hover:bg-rose-500/10 hover:text-rose-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
