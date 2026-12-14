import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  Bell,
  CheckCheck,
  CheckCircle2,
  Save,
  Sliders,
  Trash2,
  X,
} from "lucide-react";
import { api } from "../services/api";
import { AlertRules, IncidentItem } from "../types/network";

interface AlertAndIncidentsDrawerProps {
  open: boolean;
  onClose: () => void;
  incidents: IncidentItem[];
  rules: AlertRules;
  onRulesUpdated: (rules: AlertRules) => void;
  onIncidentsChanged: () => void;
  onNotify: (type: "success" | "error" | "info", text: string) => void;
}

export const AlertAndIncidentsDrawer: React.FC<AlertAndIncidentsDrawerProps> = ({
  open,
  onClose,
  incidents,
  rules,
  onRulesUpdated,
  onIncidentsChanged,
  onNotify,
}) => {
  const [tab, setTab] = useState<"incidents" | "rules">("incidents");
  const [formRules, setFormRules] = useState<AlertRules>(rules);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setFormRules(rules);
  }, [rules]);

  if (!open) return null;

  const handleSaveRules = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const updated = await api.updateAlertRules(formRules);
      onRulesUpdated(updated);
      onNotify("success", "Regras globais de alerta atualizadas com sucesso.");
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "Erro ao salvar regras.");
    } finally {
      setSaving(false);
    }
  };

  const handleAckAll = async () => {
    try {
      await api.ackIncidents();
      onIncidentsChanged();
      onNotify("info", "Todos os incidentes marcados como lidos.");
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "Falha ao atualizar incidentes.");
    }
  };

  const handleClearAll = async () => {
    try {
      await api.clearIncidents();
      onIncidentsChanged();
      onNotify("info", "Log de incidentes limpo.");
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "Falha ao limpar incidentes.");
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-sm">
      <div className="flex h-full w-full max-w-md flex-col border-l border-slate-800 bg-[#0b1120] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
          <div className="flex items-center gap-2">
            <Bell className="h-4 w-4 text-cyan-400" />
            <h3 className="text-sm font-bold text-white">Central de Alertas &amp; Incidentes</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Abas internas */}
        <div className="grid grid-cols-2 gap-1 border-b border-slate-800 bg-slate-950/60 p-2">
          <button
            type="button"
            onClick={() => setTab("incidents")}
            className={`inline-flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-semibold transition ${
              tab === "incidents"
                ? "bg-cyan-500/15 text-cyan-300 border border-cyan-500/35"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            <Bell className="h-3.5 w-3.5" />
            Log de Incidentes ({incidents.length})
          </button>
          <button
            type="button"
            onClick={() => setTab("rules")}
            className={`inline-flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-semibold transition ${
              tab === "rules"
                ? "bg-cyan-500/15 text-cyan-300 border border-cyan-500/35"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            <Sliders className="h-3.5 w-3.5" />
            Regras de Alerta
          </button>
        </div>

        {/* Conteúdo */}
        <div className="flex-1 overflow-y-auto p-4">
          {tab === "incidents" ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-[11px] uppercase tracking-wider text-slate-500">
                  Eventos persistidos em SQLite
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleAckAll}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-[11px] text-slate-300 hover:text-white"
                  >
                    <CheckCheck className="h-3 w-3 text-emerald-400" />
                    Marcar lidos
                  </button>
                  <button
                    type="button"
                    onClick={handleClearAll}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1 text-[11px] text-slate-400 hover:border-rose-500/40 hover:text-rose-300"
                  >
                    <Trash2 className="h-3 w-3" />
                    Limpar
                  </button>
                </div>
              </div>

              {incidents.length === 0 ? (
                <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-8 text-center text-xs text-slate-500">
                  Nenhum incidente registrado até o momento. Todas as conexões monitoradas estão
                  saudáveis.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {incidents.map((inc) => {
                    const style =
                      inc.severity === "critical"
                        ? "border-rose-500/35 bg-rose-950/20"
                        : inc.severity === "warning"
                          ? "border-amber-500/35 bg-amber-950/20"
                          : "border-emerald-500/35 bg-emerald-950/20";
                    let ts = inc.started_at;
                    try {
                      ts = new Date(inc.started_at).toLocaleString("pt-BR", {
                        dateStyle: "short",
                        timeStyle: "medium",
                      });
                    } catch {
                      // ignora
                    }
                    return (
                      <div key={inc.id} className={`rounded-xl border p-3 text-xs ${style}`}>
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-1.5 font-semibold text-slate-100">
                            {inc.event_type === "recovered" ? (
                              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                            ) : (
                              <AlertTriangle
                                className={`h-3.5 w-3.5 ${
                                  inc.severity === "critical" ? "text-rose-400" : "text-amber-400"
                                }`}
                              />
                            )}
                            <span>{inc.label}</span>
                            <span className="font-mono text-[10px] text-slate-400">
                              ({inc.target})
                            </span>
                          </div>
                          {!inc.acknowledged && (
                            <span className="h-2 w-2 rounded-full bg-cyan-400 shrink-0 mt-1" />
                          )}
                        </div>
                        <p className="mt-1.5 text-slate-300 leading-relaxed">{inc.message}</p>
                        <div className="mt-2 flex items-center justify-between font-mono text-[10px] text-slate-500">
                          <span>{ts}</span>
                          {inc.duration_seconds !== null && (
                            <span className="text-emerald-300">
                              Duração: {inc.duration_seconds.toFixed(0)}s
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : (
            <form onSubmit={handleSaveRules} className="space-y-4">
              <p className="text-xs leading-relaxed text-slate-400">
                Defina os limites globais que disparam status <strong>Degradado</strong>,{" "}
                <strong>Offline</strong> e o registro automático no Log de Incidentes.
              </p>

              <div className="space-y-3">
                <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5">
                  <label className="text-xs font-semibold text-slate-200">
                    Limite de Latência (Alerta / Degradado)
                  </label>
                  <div className="mt-2 flex items-center gap-2">
                    <input
                      type="number"
                      min={10}
                      max={5000}
                      step={5}
                      value={formRules.latency_threshold_ms}
                      onChange={(e) =>
                        setFormRules({
                          ...formRules,
                          latency_threshold_ms: Number(e.target.value) || 100,
                        })
                      }
                      className="w-28 rounded-xl border border-slate-700 bg-slate-900 px-3 py-1.5 font-mono text-sm text-cyan-300 outline-none focus:border-cyan-400"
                    />
                    <span className="font-mono text-xs text-slate-400">ms</span>
                  </div>
                </div>

                <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5">
                  <label className="text-xs font-semibold text-slate-200">
                    Limite de Perda de Pacotes (%)
                  </label>
                  <div className="mt-2 flex items-center gap-2">
                    <input
                      type="number"
                      min={1}
                      max={100}
                      step={1}
                      value={formRules.packet_loss_threshold_pct}
                      onChange={(e) =>
                        setFormRules({
                          ...formRules,
                          packet_loss_threshold_pct: Number(e.target.value) || 10,
                        })
                      }
                      className="w-28 rounded-xl border border-slate-700 bg-slate-900 px-3 py-1.5 font-mono text-sm text-amber-300 outline-none focus:border-cyan-400"
                    />
                    <span className="font-mono text-xs text-slate-400">%</span>
                  </div>
                </div>

                <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5">
                  <label className="text-xs font-semibold text-slate-200">
                    Marcar Offline após falhas seguidas
                  </label>
                  <div className="mt-2 flex items-center gap-2">
                    <input
                      type="number"
                      min={1}
                      max={20}
                      step={1}
                      value={formRules.offline_consecutive_failures}
                      onChange={(e) =>
                        setFormRules({
                          ...formRules,
                          offline_consecutive_failures: Number(e.target.value) || 3,
                        })
                      }
                      className="w-28 rounded-xl border border-slate-700 bg-slate-900 px-3 py-1.5 font-mono text-sm text-rose-300 outline-none focus:border-cyan-400"
                    />
                    <span className="font-mono text-xs text-slate-400">pacotes perdidos</span>
                  </div>
                </div>
              </div>

              <button
                type="submit"
                disabled={saving}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-cyan-500 to-emerald-500 py-2.5 text-xs font-bold text-slate-950 transition hover:brightness-110 disabled:opacity-50"
              >
                <Save className="h-4 w-4" />
                {saving ? "Salvando..." : "Salvar Regras de Alerta"}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
