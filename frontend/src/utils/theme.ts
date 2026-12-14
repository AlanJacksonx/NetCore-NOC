export type ThemeId =
  | "oled"
  | "obsidian"
  | "monochrome"
  | "cyberpunk"
  | "matrix"
  | "synthwave"
  | "crimson"
  | "arctic"
  | "amber"
  | "nordic"
  | "sentinel"
  | "biohazard";

export type SurfaceStyle = "flat" | "hairline" | "glass" | "glow";
export type DensityMode = "comfortable" | "compact";
export type RadiusMode = "sharp" | "technical" | "rounded";
export type TextureMode = "none" | "grid" | "dots" | "scanlines";
export type FontScale = 90 | 100 | 110;
export type MonoStyle = "modern" | "terminal" | "tabular";

export interface ThemeSettings {
  theme: ThemeId;
  accentOverride: string | null;
  surface: SurfaceStyle;
  fontScale: FontScale;
  monoStyle: MonoStyle;
  density: DensityMode;
  radius: RadiusMode;
  texture: TextureMode;
  sidebarCollapsed: boolean;
  threatPulse: boolean;
  brandName: string;
  brandSubtitle: string;
  defaultTab: string;
}

export interface ThemeDefinition {
  id: ThemeId;
  name: string;
  subtitle: string;
  bg: string;
  accent: string;
  accent2: string;
  featured?: boolean;
}

export const THEMES: ThemeDefinition[] = [
  {
    id: "oled",
    name: "OLED True Black",
    subtitle: "Preto #000000 absoluto + bordas cirúrgicas 1px",
    bg: "#000000",
    accent: "#22d3ee",
    accent2: "#10b981",
    featured: true,
  },
  {
    id: "obsidian",
    name: "Obsidian Emerald",
    subtitle: "Padrão NOC — Preto profundo + Ciano/Esmeralda",
    bg: "#09090b",
    accent: "#06b6d4",
    accent2: "#10b981",
  },
  {
    id: "monochrome",
    name: "Monochrome Pro",
    subtitle: "Preto/grafite/branco puro estilo Linear/Bloomberg",
    bg: "#070708",
    accent: "#f8fafc",
    accent2: "#94a3b8",
  },
  {
    id: "cyberpunk",
    name: "Cyberpunk Neon",
    subtitle: "Roxo escuro + Magenta & Ciano neon",
    bg: "#0a0514",
    accent: "#f43f5e",
    accent2: "#06b6d4",
  },
  {
    id: "matrix",
    name: "Matrix Terminal",
    subtitle: "Preto absoluto + Verde fósforo hacker",
    bg: "#020602",
    accent: "#22c55e",
    accent2: "#4ade80",
  },
  {
    id: "synthwave",
    name: "Synthwave Pulse",
    subtitle: "Azul-meia-noite + Violeta & Âmbar",
    bg: "#0f0728",
    accent: "#a855f7",
    accent2: "#f59e0b",
  },
  {
    id: "crimson",
    name: "Crimson SOC",
    subtitle: "Grafite escuro + Vermelho tático & Laranja",
    bg: "#0c0a09",
    accent: "#ef4444",
    accent2: "#f97316",
  },
  {
    id: "arctic",
    name: "Arctic Frost",
    subtitle: "Slate frio + Azul gelo ultra-clean",
    bg: "#0b1120",
    accent: "#38bdf8",
    accent2: "#818cf8",
  },
  {
    id: "amber",
    name: "Amber Mainframe",
    subtitle: "Preto carvão + Âmbar retrô de mainframe",
    bg: "#090704",
    accent: "#f59e0b",
    accent2: "#fbbf24",
  },
  {
    id: "nordic",
    name: "Nordic Slate",
    subtitle: "Paleta Nord sóbria para turnos longos",
    bg: "#1b212c",
    accent: "#88c0d0",
    accent2: "#a3be8c",
  },
  {
    id: "sentinel",
    name: "Sentinel Stealth",
    subtitle: "Preto fosco #030712 + Azul tático & aço escovado",
    bg: "#030712",
    accent: "#0ea5e9",
    accent2: "#64748b",
  },
  {
    id: "biohazard",
    name: "Biohazard SOC",
    subtitle: "Preto #000000 + Lima radioativo & alertas âmbar",
    bg: "#000000",
    accent: "#84cc16",
    accent2: "#f59e0b",
  },
];

export const ACCENT_SWATCHES: { name: string; hex: string }[] = [
  { name: "Esmeralda", hex: "#10b981" },
  { name: "Ciano", hex: "#06b6d4" },
  { name: "Azul Royal", hex: "#3b82f6" },
  { name: "Violeta", hex: "#a855f7" },
  { name: "Rosa", hex: "#f43f5e" },
  { name: "Vermelho", hex: "#ef4444" },
  { name: "Âmbar", hex: "#f59e0b" },
  { name: "Branco Puro", hex: "#ffffff" },
  { name: "Lima", hex: "#84cc16" },
  { name: "Laranja", hex: "#f97316" },
];

const STORAGE_KEY = "netcore_noc_studio_v5";

export const DEFAULT_THEME_SETTINGS: ThemeSettings = {
  theme: "oled",
  accentOverride: null,
  surface: "hairline",
  fontScale: 100,
  monoStyle: "modern",
  density: "comfortable",
  radius: "rounded",
  texture: "none",
  sidebarCollapsed: false,
  threatPulse: true,
  brandName: "NetCore NOC",
  brandSubtitle: "Sentinel SOC v7.0",
  defaultTab: "overview",
};

function hexToRgbString(hex: string): string | null {
  const clean = hex.replace("#", "").trim();
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `${r}, ${g}, ${b}`;
}

export function loadThemeSettings(): ThemeSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_THEME_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<ThemeSettings>;
    return {
      theme: THEMES.some((t) => t.id === parsed.theme)
        ? (parsed.theme as ThemeId)
        : DEFAULT_THEME_SETTINGS.theme,
      accentOverride: typeof parsed.accentOverride === "string" ? parsed.accentOverride : null,
      surface: (["flat", "hairline", "glass", "glow"] as const).includes(
        parsed.surface as SurfaceStyle
      )
        ? (parsed.surface as SurfaceStyle)
        : DEFAULT_THEME_SETTINGS.surface,
      fontScale: ([90, 100, 110] as const).includes(parsed.fontScale as FontScale)
        ? (parsed.fontScale as FontScale)
        : 100,
      monoStyle: (["modern", "terminal", "tabular"] as const).includes(
        parsed.monoStyle as MonoStyle
      )
        ? (parsed.monoStyle as MonoStyle)
        : "modern",
      density: parsed.density === "compact" ? "compact" : "comfortable",
      radius: (["sharp", "technical", "rounded"] as const).includes(parsed.radius as RadiusMode)
        ? (parsed.radius as RadiusMode)
        : "rounded",
      texture: (["none", "grid", "dots", "scanlines"] as const).includes(
        parsed.texture as TextureMode
      )
        ? (parsed.texture as TextureMode)
        : "none",
      sidebarCollapsed: Boolean(parsed.sidebarCollapsed),
      threatPulse: typeof parsed.threatPulse === "boolean" ? parsed.threatPulse : true,
      brandName:
        typeof parsed.brandName === "string" && parsed.brandName.trim()
          ? parsed.brandName
          : DEFAULT_THEME_SETTINGS.brandName,
      brandSubtitle:
        typeof parsed.brandSubtitle === "string"
          ? parsed.brandSubtitle
          : DEFAULT_THEME_SETTINGS.brandSubtitle,
      defaultTab:
        typeof parsed.defaultTab === "string" && parsed.defaultTab
          ? parsed.defaultTab
          : DEFAULT_THEME_SETTINGS.defaultTab,
    };
  } catch {
    return DEFAULT_THEME_SETTINGS;
  }
}

export function applyThemeSettings(settings: ThemeSettings): void {
  const root = document.documentElement;
  root.setAttribute("data-theme", settings.theme);
  root.setAttribute("data-surface", settings.surface);
  root.setAttribute("data-density", settings.density);
  root.setAttribute("data-radius", settings.radius);
  root.setAttribute("data-texture", settings.texture);
  root.setAttribute("data-mono", settings.monoStyle);
  root.style.fontSize = `${settings.fontScale}%`;

  if (settings.accentOverride) {
    const rgb = hexToRgbString(settings.accentOverride);
    if (rgb) {
      root.style.setProperty("--noc-accent", settings.accentOverride);
      root.style.setProperty("--noc-accent-rgb", rgb);
    }
  } else {
    root.style.removeProperty("--noc-accent");
    root.style.removeProperty("--noc-accent-rgb");
  }

  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // ignora
  }
}
