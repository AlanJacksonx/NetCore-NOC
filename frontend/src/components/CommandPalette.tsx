import React, { useEffect, useMemo, useState } from "react";
import {
  Maximize2,
  Palette,
  Route,
  Search,
  Stethoscope,
  Terminal,
  X,
} from "lucide-react";
import { THEMES, ThemeId } from "../utils/theme";

export interface PaletteAction {
  id: string;
  group: string;
  label: string;
  hint?: string;
  run: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  navActions: PaletteAction[];
  onSelectTheme: (theme: ThemeId) => void;
  onOpenThemeStudio: () => void;
  onToggleWallboard: () => void;
  onRunDiagnose: (target: string) => void;
  onRunMtr: (target: string) => void;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  open,
  onClose,
  navActions,
  onSelectTheme,
  onOpenThemeStudio,
  onToggleWallboard,
  onRunDiagnose,
  onRunMtr,
}) => {
  const [query, setQuery] = useState("");

  useEffect(() => {
    if (open) setQuery("");
  }, [open]);

  const trimmed = query.trim();
  const looksLikeTarget =
    trimmed.length >= 3 &&
    !trimmed.includes(" ") &&
    (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(trimmed) || /^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(trimmed));

  const allActions = useMemo<PaletteAction[]>(() => {
    const quickTargetActions: PaletteAction[] = looksLikeTarget
      ? [
          {
            id: `diag-${trimmed}`,
            group: "Ação Instantânea",
            label: `Diagnóstico Completo em ${trimmed}`,
            hint: "DNS, Portas, MTU, SSL, WHOIS, Rota",
            run: () => onRunDiagnose(trimmed),
          },
          {
            id: `mtr-${trimmed}`,
            group: "Ação Instantânea",
            label: `Iniciar MTR Ao Vivo em ${trimmed}`,
            hint: "Traceroute contínuo 1s",
            run: () => onRunMtr(trimmed),
          },
        ]
      : [];

    const themeActions: PaletteAction[] = [
      {
        id: "open-theme-studio",
        group: "Visual & Modo TV",
        label: "Abrir NOC Studio (Temas & Visual)",
        hint: "Glow, Grid, Densidade",
        run: onOpenThemeStudio,
      },
      {
        id: "toggle-wallboard",
        group: "Visual & Modo TV",
        label: "Alternar Modo TV / Wallboard",
        hint: "Tela cheia",
        run: onToggleWallboard,
      },
      ...THEMES.map((t) => ({
        id: `theme-${t.id}`,
        group: "Temas",
        label: `Tema: ${t.name}`,
        hint: t.subtitle,
        run: () => onSelectTheme(t.id),
      })),
    ];

    const combined = [...quickTargetActions, ...navActions, ...themeActions];
    if (!trimmed) return combined;
    const q = trimmed.toLowerCase();
    return combined.filter(
      (a) =>
        a.group === "Ação Instantânea" ||
        a.label.toLowerCase().includes(q) ||
        (a.hint || "").toLowerCase().includes(q) ||
        a.group.toLowerCase().includes(q)
    );
  }, [
    looksLikeTarget,
    trimmed,
    navActions,
    onRunDiagnose,
    onRunMtr,
    onOpenThemeStudio,
    onToggleWallboard,
    onSelectTheme,
  ]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/70 pt-20 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="noc-card noc-card-glow w-full max-w-xl overflow-hidden rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Input */}
        <div className="flex items-center gap-3 border-b border-slate-800 px-4 py-3.5">
          <Search className="h-4 w-4 noc-accent-text shrink-0" />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") onClose();
              if (e.key === "Enter" && allActions.length > 0) {
                allActions[0].run();
                onClose();
              }
            }}
            placeholder="Ir para aba, trocar tema ou digite um IP/domínio (ex: 1.1.1.1)..."
            className="flex-1 bg-transparent text-sm text-slate-100 placeholder-slate-500 outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Lista */}
        <div className="max-h-96 overflow-y-auto p-2 space-y-1">
          {allActions.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">
              Nenhum comando encontrado para &quot;{query}&quot;.
            </div>
          ) : (
            allActions.map((act) => (
              <button
                key={act.id}
                type="button"
                onClick={() => {
                  act.run();
                  onClose();
                }}
                className="flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left text-xs transition hover:bg-slate-800/80"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  {act.id.startsWith("diag-") ? (
                    <Stethoscope className="h-3.5 w-3.5 text-cyan-400 shrink-0" />
                  ) : act.id.startsWith("mtr-") ? (
                    <Route className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                  ) : act.id.startsWith("theme-") || act.id === "open-theme-studio" ? (
                    <Palette className="h-3.5 w-3.5 noc-accent-text shrink-0" />
                  ) : act.id === "toggle-wallboard" ? (
                    <Maximize2 className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                  ) : (
                    <Terminal className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                  )}
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-100 truncate">{act.label}</div>
                    {act.hint && <div className="text-[10px] text-slate-500 truncate">{act.hint}</div>}
                  </div>
                </div>
                <span className="shrink-0 rounded-md border border-slate-800 bg-slate-950 px-2 py-0.5 font-mono text-[10px] text-slate-400">
                  {act.group}
                </span>
              </button>
            ))
          )}
        </div>

        <div className="flex items-center justify-between border-t border-slate-800 bg-slate-950/80 px-4 py-2 font-mono text-[10px] text-slate-500">
          <span>Enter para executar • Esc para fechar</span>
          <span>NetCore NOC v3.0</span>
        </div>
      </div>
    </div>
  );
};
