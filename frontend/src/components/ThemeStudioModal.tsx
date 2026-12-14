import React, { useRef } from "react";
import {
  Check,
  Download,
  Palette,
  RotateCcw,
  Sparkles,
  Upload,
  X,
} from "lucide-react";
import { api } from "../services/api";
import {
  ACCENT_SWATCHES,
  DEFAULT_THEME_SETTINGS,
  DensityMode,
  FontScale,
  MonoStyle,
  RadiusMode,
  SurfaceStyle,
  TextureMode,
  THEMES,
  ThemeId,
  ThemeSettings,
} from "../utils/theme";

interface ThemeStudioModalProps {
  open: boolean;
  onClose: () => void;
  settings: ThemeSettings;
  onChange: (next: ThemeSettings) => void;
  onNotify?: (type: "success" | "error" | "info", text: string) => void;
}

export const ThemeStudioModal: React.FC<ThemeStudioModalProps> = ({
  open,
  onClose,
  settings,
  onChange,
  onNotify,
}) => {
  const fileRef = useRef<HTMLInputElement | null>(null);
  if (!open) return null;

  const update = (patch: Partial<ThemeSettings>) => onChange({ ...settings, ...patch });

  const handleExportProfile = async () => {
    try {
      const backendCfg = await api.exportConfig();
      let monitorLayout = null;
      let overviewKpis = null;
      try {
        monitorLayout = JSON.parse(localStorage.getItem("netcore_noc_monitor_layout_v6") || "null");
        overviewKpis = JSON.parse(localStorage.getItem("netcore_noc_overview_kpis_v6") || "null");
      } catch {
        // ignora
      }
      const fullProfile = {
        ...backendCfg,
        theme_settings: settings,
        monitor_layout: monitorLayout,
        overview_kpis: overviewKpis,
        exported_at: new Date().toISOString(),
      };
      const blob = new Blob([JSON.stringify(fullProfile, null, 2)], {
        type: "application/json;charset=utf-8",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `netcore-noc-profile-v6-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      onNotify?.("success", "Perfil completo (alvos, layout modular, watchlist, alertas e NOC Studio) exportado!");
    } catch (err) {
      onNotify?.("error", err instanceof Error ? err.message : "Erro ao exportar configuração.");
    }
  };

  const handleImportProfile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Record<string, unknown>;
      if (parsed.theme_settings && typeof parsed.theme_settings === "object") {
        onChange({ ...settings, ...(parsed.theme_settings as Partial<ThemeSettings>) });
      }
      if (parsed.monitor_layout) {
        localStorage.setItem("netcore_noc_monitor_layout_v6", JSON.stringify(parsed.monitor_layout));
      }
      if (parsed.overview_kpis) {
        localStorage.setItem("netcore_noc_overview_kpis_v6", JSON.stringify(parsed.overview_kpis));
      }
      const res = await api.importConfig(parsed);
      onNotify?.(
        "success",
        `Perfil restaurado! ${res.imported_targets} alvo(s) e ${res.imported_watchlist} serviço(s) importados.`
      );
    } catch (err) {
      onNotify?.("error", err instanceof Error ? err.message : "Arquivo JSON inválido.");
    } finally {
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const handleReset = () => {
    onChange({ ...DEFAULT_THEME_SETTINGS });
    onNotify?.("info", "Preferências visuais restauradas para o padrão OLED True Black.");
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end pointer-events-none">
      {/* Área clicável transparente à esquerda para fechar sem tampar o dashboard */}
      <div className="flex-1 pointer-events-auto bg-black/20" onClick={onClose} />

      {/* Drawer Lateral Translúcido */}
      <aside className="pointer-events-auto flex h-full w-full max-w-md flex-col border-l border-white/10 bg-black/80 backdrop-blur-2xl shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <Palette className="h-5 w-5 noc-accent-text" />
            <div>
              <h3 className="text-sm font-bold text-white">NOC Studio Pro</h3>
              <p className="text-[11px] text-slate-400">
                Preview ao vivo por trás do painel • v5.0
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={handleReset}
              title="Restaurar Padrão"
              className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white"
            >
              <RotateCcw className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Conteúdo Scrollável */}
        <div className="flex-1 overflow-y-auto p-5 space-y-6">
          {/* 1. 10 Temas Profissionais */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                12 Temas Profissionais Curados
              </span>
              <span className="font-mono text-[10px] noc-accent-text">OLED &amp; SOC Ready</span>
            </div>
            <div className="grid grid-cols-1 gap-2">
              {THEMES.map((t) => {
                const active = settings.theme === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => update({ theme: t.id as ThemeId })}
                    className={`flex items-center justify-between gap-2.5 rounded-xl border px-3 py-2.5 text-left transition ${
                      active
                        ? "border-white/40 bg-white/10"
                        : "border-white/10 bg-black/40 hover:border-white/20"
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/15"
                        style={{ backgroundColor: t.bg }}
                      >
                        <span
                          className="h-2.5 w-2.5 rounded-full"
                          style={{ backgroundColor: t.accent }}
                        />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-bold text-slate-100 truncate">
                            {t.name}
                          </span>
                          {t.featured && (
                            <span className="rounded bg-white/15 px-1.5 py-0.5 font-mono text-[9px] font-bold text-white">
                              DESTAQUE
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] text-slate-400 truncate">{t.subtitle}</div>
                      </div>
                    </div>
                    {active && <Check className="h-4 w-4 shrink-0 noc-accent-text" />}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 2. Cor de Destaque (Accent Override) */}
          <div className="space-y-2.5 border-t border-white/10 pt-4">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Cor de Destaque (Accent Override)
              </span>
              {settings.accentOverride && (
                <button
                  type="button"
                  onClick={() => update({ accentOverride: null })}
                  className="text-[10px] text-slate-400 hover:text-white underline"
                >
                  Usar padrão do tema
                </button>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {ACCENT_SWATCHES.map((sw) => {
                const selected = settings.accentOverride === sw.hex;
                return (
                  <button
                    key={sw.hex}
                    type="button"
                    title={sw.name}
                    onClick={() => update({ accentOverride: sw.hex })}
                    className={`h-7 w-7 rounded-full border-2 transition ${
                      selected ? "border-white scale-110" : "border-white/20 hover:scale-105"
                    }`}
                    style={{ backgroundColor: sw.hex }}
                  />
                );
              })}
              <label
                title="Color Picker personalizado"
                className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border border-dashed border-white/40 bg-black/60 text-[10px] text-slate-300"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <input
                  type="color"
                  value={settings.accentOverride || "#22d3ee"}
                  onChange={(e) => update({ accentOverride: e.target.value })}
                  className="sr-only"
                />
              </label>
            </div>
          </div>

          {/* 3. Estilo de Superfície / Cards */}
          <div className="space-y-2 border-t border-white/10 pt-4">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Estilo de Superfície / Cards
            </span>
            <div className="grid grid-cols-2 gap-1.5">
              {(
                [
                  { id: "flat", label: "Flat Técnico" },
                  { id: "hairline", label: "OLED Hairline" },
                  { id: "glass", label: "Glassmorphism" },
                  { id: "glow", label: "Neon Glow" },
                ] as { id: SurfaceStyle; label: string }[]
              ).map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => update({ surface: s.id })}
                  className={`rounded-lg border py-2 text-xs font-medium transition ${
                    settings.surface === s.id
                      ? "noc-nav-active"
                      : "border-white/10 bg-black/40 text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>

          {/* 4. Tipografia & Escala */}
          <div className="grid grid-cols-2 gap-3 border-t border-white/10 pt-4">
            <div className="space-y-1.5">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Escala da Fonte
              </span>
              <div className="grid grid-cols-3 gap-1">
                {([90, 100, 110] as FontScale[]).map((sc) => (
                  <button
                    key={sc}
                    type="button"
                    onClick={() => update({ fontScale: sc })}
                    className={`rounded-lg border py-1.5 font-mono text-[11px] ${
                      settings.fontScale === sc
                        ? "noc-nav-active"
                        : "border-white/10 bg-black/40 text-slate-400"
                    }`}
                  >
                    {sc}%
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Fonte Técnica
              </span>
              <select
                value={settings.monoStyle}
                onChange={(e) => update({ monoStyle: e.target.value as MonoStyle })}
                className="w-full rounded-lg border border-white/15 bg-black/60 px-2.5 py-1.5 text-xs text-slate-200 outline-none"
              >
                <option value="modern">Mono Moderna</option>
                <option value="terminal">Terminal Clássico</option>
                <option value="tabular">Sans Tabular</option>
              </select>
            </div>
          </div>

          {/* 5. Raio das Bordas, Densidade & Textura */}
          <div className="space-y-3 border-t border-white/10 pt-4">
            <div className="space-y-1.5">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Raio das Bordas
              </span>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: "sharp", label: "Reto 2px" },
                    { id: "technical", label: "Técnico 6px" },
                    { id: "rounded", label: "Suave 12px" },
                  ] as { id: RadiusMode; label: string }[]
                ).map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => update({ radius: r.id })}
                    className={`rounded-lg border py-1.5 text-xs ${
                      settings.radius === r.id
                        ? "noc-nav-active"
                        : "border-white/10 bg-black/40 text-slate-400"
                    }`}
                  >
                    {r.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Densidade
                </span>
                <div className="grid grid-cols-2 gap-1">
                  {(
                    [
                      { id: "comfortable", label: "Normal" },
                      { id: "compact", label: "Compacta" },
                    ] as { id: DensityMode; label: string }[]
                  ).map((d) => (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => update({ density: d.id })}
                      className={`rounded-lg border py-1.5 text-[11px] ${
                        settings.density === d.id
                          ? "noc-nav-active"
                          : "border-white/10 bg-black/40 text-slate-400"
                      }`}
                    >
                      {d.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Textura de Fundo
                </span>
                <select
                  value={settings.texture}
                  onChange={(e) => update({ texture: e.target.value as TextureMode })}
                  className="w-full rounded-lg border border-white/15 bg-black/60 px-2.5 py-1.5 text-xs text-slate-200 outline-none"
                >
                  <option value="none">Nenhuma (Puro)</option>
                  <option value="grid">Grid Tático</option>
                  <option value="dots">Dot Matrix</option>
                  <option value="scanlines">Scanlines</option>
                </select>
              </div>
            </div>
          </div>

          {/* 6. HUD Tático, Branding & Aba Inicial */}
          <div className="space-y-2.5 border-t border-white/10 pt-4">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              HUD Tático, Branding &amp; Aba Inicial
            </span>
            <button
              type="button"
              onClick={() => update({ threatPulse: !settings.threatPulse })}
              className={`w-full flex items-center justify-between rounded-xl border px-3 py-2 text-xs transition ${
                settings.threatPulse
                  ? "noc-nav-active"
                  : "border-white/10 bg-black/40 text-slate-400"
              }`}
            >
              <span>Modo Alerta Visual (Threat Pulse DEFCON 1/2)</span>
              <span className="font-mono text-[10px] font-bold">
                {settings.threatPulse ? "ON" : "OFF"}
              </span>
            </button>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                value={settings.brandName}
                onChange={(e) => update({ brandName: e.target.value })}
                placeholder="Nome do Painel"
                className="rounded-lg border border-white/15 bg-black/60 px-2.5 py-1.5 text-xs text-slate-100 outline-none"
              />
              <input
                type="text"
                value={settings.brandSubtitle}
                onChange={(e) => update({ brandSubtitle: e.target.value })}
                placeholder="Subtítulo"
                className="rounded-lg border border-white/15 bg-black/60 px-2.5 py-1.5 text-xs text-slate-300 outline-none"
              />
            </div>
            <select
              value={settings.defaultTab}
              onChange={(e) => update({ defaultTab: e.target.value })}
              className="w-full rounded-lg border border-white/15 bg-black/60 px-2.5 py-1.5 text-xs text-slate-200 outline-none"
            >
              <option value="overview">Aba Inicial: Visão Geral (Executiva)</option>
              <option value="monitor">Aba Inicial: Monitor Ao Vivo</option>
              <option value="traffic">Aba Inicial: Tráfego &amp; Conexões</option>
              <option value="diagnostics">Aba Inicial: Diagnóstico Completo</option>
            </select>
          </div>

          {/* 7. Backup & Restauração */}
          <div className="space-y-2 border-t border-white/10 pt-4 pb-4">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Perfil Portátil (.json)
            </span>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={handleExportProfile}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-cyan-500/35 bg-cyan-500/10 py-2 text-xs font-semibold text-cyan-300 hover:bg-cyan-500/20"
              >
                <Download className="h-3.5 w-3.5" />
                Exportar
              </button>
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-emerald-500/35 bg-emerald-500/10 py-2 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20"
              >
                <Upload className="h-3.5 w-3.5" />
                Importar
              </button>
              <input
                ref={fileRef}
                type="file"
                accept="application/json,.json"
                onChange={handleImportProfile}
                className="hidden"
              />
            </div>
          </div>
        </div>
      </aside>
    </div>
  );
};
