import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  Bell,
  Cable,
  Clock,
  Command,
  Gamepad2,
  Gauge,
  GitFork,
  History,
  LayoutDashboard,
  Maximize2,
  Minimize2,
  Network,
  Palette,
  PanelLeftClose,
  PanelLeftOpen,
  Radio,
  RefreshCw,
  Route,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Stethoscope,
  Terminal,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
  Wrench,
} from "lucide-react";
import { AlertAndIncidentsDrawer } from "./components/AlertAndIncidentsDrawer";
import { BlockIpModal } from "./components/BlockIpModal";
import { CloudGamesView } from "./components/CloudGamesView";
import { CommandPalette, PaletteAction } from "./components/CommandPalette";
import { ConsoleView } from "./components/ConsoleView";
import { DiagnosticsSuite } from "./components/DiagnosticsSuite";
import { HistoryView } from "./components/HistoryView";
import { LanScannerView } from "./components/LanScannerView";
import { LiveMonitor } from "./components/LiveMonitor";
import { MtrLiveView } from "./components/MtrLiveView";
import { OverviewView } from "./components/OverviewView";
import { SocSentinelView } from "./components/SocSentinelView";
import { SpeedtestView } from "./components/SpeedtestView";
import { ThemeStudioModal } from "./components/ThemeStudioModal";
import { ToastContainer, ToastMessage } from "./components/Toast";
import { ToolsView } from "./components/ToolsView";
import { TopologyView } from "./components/TopologyView";
import { TrafficView } from "./components/TrafficView";
import { WatchlistView } from "./components/WatchlistView";
import { api, openResilientWebSocket, ResilientWebSocket, SocAnomaliesResponse } from "./services/api";
import {
  AlertRules,
  FullDiagnosticReport,
  IncidentItem,
  IncidentWsEvent,
  LanDevice,
  MonitorSnapshot,
  MonitorTargetState,
} from "./types/network";
import { playNocBeep } from "./utils/nocSound";
import {
  applyThemeSettings,
  loadThemeSettings,
  THEMES,
  ThemeSettings,
} from "./utils/theme";

const EXPECTED_BACKEND_VERSION = "7.0.0";

type ActiveTab =
  | "overview"
  | "monitor"
  | "soc"
  | "traffic"
  | "topology"
  | "mtr"
  | "lan"
  | "speedtest"
  | "cloud_games"
  | "watchlist"
  | "diagnostics"
  | "console"
  | "tools"
  | "history";

export default function App() {
  const [themeSettings, setThemeSettings] = useState<ThemeSettings>(() => loadThemeSettings());
  const [activeTab, setActiveTab] = useState<ActiveTab>(
    () => (loadThemeSettings().defaultTab as ActiveTab) || "overview"
  );
  const [targets, setTargets] = useState<MonitorTargetState[]>([]);
  const [globalMos, setGlobalMos] = useState<number | null>(null);
  const [wsStatus, setWsStatus] = useState<"connected" | "reconnecting" | "disconnected">(
    "reconnecting"
  );
  const [backendAlert, setBackendAlert] = useState<string | null>(null);
  const [nowClock, setNowClock] = useState<string>(() =>
    new Date().toLocaleTimeString("pt-BR")
  );
  const [quickTarget, setQuickTarget] = useState<string | undefined>(undefined);
  const [mtrTarget, setMtrTarget] = useState<string | undefined>(undefined);
  const [loadedReport, setLoadedReport] = useState<FullDiagnosticReport | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  // Alertas, Incidentes, Som NOC e Modo TV
  const [soundEnabled, setSoundEnabled] = useState(false);
  const [wallboardMode, setWallboardMode] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [incidents, setIncidents] = useState<IncidentItem[]>([]);
  const [alertRules, setAlertRules] = useState<AlertRules>({
    latency_threshold_ms: 100,
    packet_loss_threshold_pct: 10,
    offline_consecutive_failures: 3,
  });

  // NOC Studio Pro Drawer, Ctrl+K, Tráfego snapshot & Dispositivos LAN
  const [themeModalOpen, setThemeModalOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [trafficSnap, setTrafficSnap] = useState<{ rx_mbps: number; tx_mbps: number }>({
    rx_mbps: 0,
    tx_mbps: 0,
  });
  const [lanDevices, setLanDevices] = useState<LanDevice[]>([]);
  const [socStatus, setSocStatus] = useState<SocAnomaliesResponse | null>(null);
  const [blockIpTarget, setBlockIpTarget] = useState<string | null>(null);

  const monitorWsRef = useRef<ResilientWebSocket | null>(null);
  const soundEnabledRef = useRef(soundEnabled);
  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
  }, [soundEnabled]);

  useEffect(() => {
    applyThemeSettings(themeSettings);
  }, [themeSettings]);

  // Atalho global Ctrl+K
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const notify = useCallback((type: "success" | "error" | "info", text: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-3), { id, type, text }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const refreshIncidents = useCallback(() => {
    api
      .listIncidents(100)
      .then((rows) => setIncidents(rows))
      .catch(() => {});
  }, []);

  // Verificação de versão do Backend (/api/health v5.0.0)
  useEffect(() => {
    api
      .getHealth()
      .then((h) => {
        if (h.version !== EXPECTED_BACKEND_VERSION) {
          setBackendAlert(
            `Backend detectado na versão ${h.version || "antiga"} (esperado v${EXPECTED_BACKEND_VERSION}). Reinicie usando '.\\start.ps1' para ativar todas as rotas v5.0.`
          );
        } else {
          setBackendAlert(null);
        }
      })
      .catch(() => {
        setBackendAlert(
          "Backend inacessível na porta 8000. Execute '.\\start.ps1' na pasta do projeto para iniciar o servidor v5.0."
        );
      });
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowClock(new Date().toLocaleTimeString("pt-BR"));
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    api
      .getAlertRules()
      .then((r) => setAlertRules(r))
      .catch(() => {});
    refreshIncidents();
  }, [refreshIncidents]);

  // WebSocket /ws/monitor resiliente
  useEffect(() => {
    api
      .getMonitorState()
      .then((snap) => {
        if (snap?.targets) {
          setTargets(snap.targets);
          if (snap.rules) setAlertRules(snap.rules);
          if (snap.global_mos !== undefined) setGlobalMos(snap.global_mos ?? null);
        }
      })
      .catch(() => {});

    const socket = openResilientWebSocket(
      "/ws/monitor",
      {
        onStatusChange: (st) => setWsStatus(st),
        onOpen: () => setBackendAlert((prev) => (prev?.includes("inacessível") ? null : prev)),
        onMessage: (event) => {
          try {
            const payload = JSON.parse(event.data) as MonitorSnapshot | IncidentWsEvent;
            if (payload.type === "monitor_update" && Array.isArray(payload.targets)) {
              setTargets(payload.targets);
              if (payload.rules) setAlertRules(payload.rules);
              if (payload.global_mos !== undefined) setGlobalMos(payload.global_mos ?? null);
            } else if (payload.type === "incident_event" && payload.incident) {
              const inc = payload.incident;
              setIncidents((prev) => [inc, ...prev].slice(0, 150));
              if (soundEnabledRef.current) {
                if (inc.event_type === "offline") playNocBeep("down");
                else if (inc.event_type === "recovered") playNocBeep("up");
                else playNocBeep("warn");
              }
            }
          } catch {
            // ignora
          }
        },
      },
      { autoReconnect: true, maxRetries: 5 }
    );
    monitorWsRef.current = socket;

    return () => {
      socket.close();
      monitorWsRef.current = null;
    };
  }, []);

  // Polling REST leve (4s) para throughput na barra inferior e Visão Geral
  useEffect(() => {
    const poll = () => {
      if (document.hidden) return;
      api
        .getTrafficSnapshot()
        .then((snap) => setTrafficSnap({ rx_mbps: snap.rx_mbps, tx_mbps: snap.tx_mbps }))
        .catch(() => {});
    };
    poll();
    const timer = window.setInterval(poll, 4000);
    return () => window.clearInterval(timer);
  }, []);

  // Polling leve (15s) do nível DEFCON Sentinel SOC para o badge superior
  useEffect(() => {
    const pollSoc = () => {
      if (document.hidden) return;
      api
        .getSocAnomalies()
        .then(setSocStatus)
        .catch(() => {});
    };
    pollSoc();
    const timer = window.setInterval(pollSoc, 15000);
    return () => window.clearInterval(timer);
  }, []);

  const unreadIncidents = useMemo(
    () => incidents.filter((i) => !i.acknowledged).length,
    [incidents]
  );

  const onlineSummary = useMemo(() => {
    const online = targets.filter((t) => t.status === "online").length;
    return { online, total: targets.length };
  }, [targets]);

  const currentThemeName = useMemo(
    () => THEMES.find((t) => t.id === themeSettings.theme)?.name || "OLED True Black",
    [themeSettings.theme]
  );

  const handleQuickDiagnose = useCallback((target: string) => {
    setQuickTarget(target);
    setWallboardMode(false);
    setActiveTab("diagnostics");
  }, []);

  const handleQuickMtr = useCallback((target: string) => {
    setMtrTarget(target);
    setWallboardMode(false);
    setActiveTab("mtr");
  }, []);

  const handleAddToMonitor = useCallback(
    async (ip: string, label?: string) => {
      try {
        await api.addTarget(ip, label, "Core", 1);
        notify("success", `Alvo ${ip} adicionado ao Monitor Ao Vivo.`);
        setActiveTab("monitor");
      } catch (err) {
        notify("error", err instanceof Error ? err.message : "Erro ao adicionar ao monitor.");
      }
    },
    [notify]
  );

  const handleOpenHistoryReport = (report: FullDiagnosticReport) => {
    setLoadedReport(report);
    setActiveTab("diagnostics");
  };

  const toggleWallboard = useCallback(() => {
    setWallboardMode((prev) => {
      const next = !prev;
      if (next) setActiveTab("monitor");
      return next;
    });
  }, []);

  const toggleSidebarCollapsed = () => {
    setThemeSettings((prev) => ({ ...prev, sidebarCollapsed: !prev.sidebarCollapsed }));
  };

  const navItems: { id: ActiveTab; label: string; desc: string; icon: React.ReactNode }[] = useMemo(
    () => [
      {
        id: "overview",
        label: "Visão Geral",
        desc: "Saúde 0–100 & MOS",
        icon: <LayoutDashboard className="h-4 w-4" />,
      },
      {
        id: "monitor",
        label: "Monitor Ao Vivo",
        desc: "SLA, MOS & Comparador",
        icon: <Activity className="h-4 w-4" />,
      },
      {
        id: "soc",
        label: "Segurança & SOC",
        desc: "ARP/MITM, Firewall & Z-Score",
        icon: <ShieldAlert className="h-4 w-4" />,
      },
      {
        id: "traffic",
        label: "Tráfego & Conexões",
        desc: "Por interface & netstat",
        icon: <Cable className="h-4 w-4" />,
      },
      {
        id: "topology",
        label: "Topologia Visual",
        desc: "Mapa interativo da rede",
        icon: <GitFork className="h-4 w-4" />,
      },
      {
        id: "mtr",
        label: "MTR Ao Vivo",
        desc: "Traceroute contínuo WS",
        icon: <Route className="h-4 w-4" />,
      },
      {
        id: "lan",
        label: "Rede Local (LAN)",
        desc: "Interfaces, ARP & WAN",
        icon: <Network className="h-4 w-4" />,
      },
      {
        id: "speedtest",
        label: "Velocidade & Bufferbloat",
        desc: "DL/UL & latência sob carga",
        icon: <Gauge className="h-4 w-4" />,
      },
      {
        id: "cloud_games",
        label: "Gaming & Cloud",
        desc: "STUN NAT, FPS & Portas",
        icon: <Gamepad2 className="h-4 w-4" />,
      },
      {
        id: "watchlist",
        label: "Watchlist & SSL",
        desc: "Uptime & validade TLS",
        icon: <ShieldCheck className="h-4 w-4" />,
      },
      {
        id: "diagnostics",
        label: "Diagnóstico Completo",
        desc: "DNS, DoH, SPF, MTU, SSL",
        icon: <Stethoscope className="h-4 w-4" />,
      },
      {
        id: "console",
        label: "Console NOC",
        desc: "Terminal whitelisted",
        icon: <Terminal className="h-4 w-4" />,
      },
      {
        id: "tools",
        label: "Ferramentas",
        desc: "CIDR, VLSM & OUI",
        icon: <Wrench className="h-4 w-4" />,
      },
      {
        id: "history",
        label: "Histórico",
        desc: "Banco local SQLite",
        icon: <History className="h-4 w-4" />,
      },
    ],
    []
  );

  const paletteNavActions = useMemo<PaletteAction[]>(
    () =>
      navItems.map((item) => ({
        id: `nav-${item.id}`,
        group: "Navegação",
        label: item.label,
        hint: item.desc,
        run: () => {
          setWallboardMode(false);
          setActiveTab(item.id);
        },
      })),
    [navItems]
  );

  const pageTitleMap: Record<ActiveTab, string> = {
    overview: "Visão Geral Executiva — Saúde da Rede",
    monitor: wallboardMode
      ? `${themeSettings.brandName} — Modo Wallboard / TV`
      : "Monitoramento Contínuo em Tempo Real (SLA, MOS & Multi-Alvo)",
    soc: "Sentinel SOC — Defesa Ativa, ARP/MITM & Anomalias Z-Score",
    traffic: "Monitor de Tráfego da Interface & Conexões Ativas",
    topology: "Mapa de Topologia Interativo da Rede",
    mtr: "MTR Ao Vivo (My Traceroute em Tempo Real)",
    lan: "Rede Local (LAN), Interfaces, ARP, Wake-on-LAN & WAN Tracker",
    speedtest: "Velocidade & Diagnóstico de Bufferbloat",
    cloud_games: "Matriz de Ping — Cloud BR/Latam & Games",
    watchlist: "Watchlist de Serviços, Uptime & Certificados SSL",
    diagnostics: "Suíte de Diagnóstico Sob Demanda",
    console: "Console NOC Interativo (Whitelisted)",
    tools: "Canivete Suíço de Redes",
    history: "Histórico de Diagnósticos Salvos",
  };

  const collapsed = themeSettings.sidebarCollapsed;

  return (
    <div className="min-h-screen noc-bg text-slate-100 flex flex-col lg:flex-row relative">
      {/* Threat Pulse: linha neon sutil no topo em DEFCON 1 ou 2 */}
      {themeSettings.threatPulse && socStatus && socStatus.defcon <= 2 && (
        <div className="fixed inset-x-0 top-0 z-50 h-0.5 bg-gradient-to-r from-rose-500 via-amber-400 to-rose-500 noc-threat-bar pointer-events-none" />
      )}

      {/* Sidebar Lateral Fixa & Colapsável */}
      {!wallboardMode && (
        <aside
          className={`w-full border-b lg:border-b-0 lg:border-r noc-surface backdrop-blur-xl z-30 flex flex-col transition-all duration-200 lg:fixed lg:inset-y-0 lg:left-0 ${
            collapsed ? "lg:w-[70px]" : "lg:w-64"
          }`}
        >
          {/* Branding + Botão Colapsar */}
          <div className="flex items-center justify-between gap-2 border-b border-white/10 px-4 py-3.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-black/40">
                <Radio className="h-4 w-4 noc-accent-text" />
              </div>
              {!collapsed && (
                <div className="min-w-0">
                  <h1 className="text-sm font-bold tracking-tight text-white truncate">
                    {themeSettings.brandName}
                  </h1>
                  <p className="text-[10px] text-slate-400 truncate">
                    {themeSettings.brandSubtitle}
                  </p>
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={toggleSidebarCollapsed}
              title={collapsed ? "Expandir barra lateral" : "Recolher para modo ícones"}
              className="hidden lg:inline-flex rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white"
            >
              {collapsed ? (
                <PanelLeftOpen className="h-4 w-4" />
              ) : (
                <PanelLeftClose className="h-4 w-4" />
              )}
            </button>
          </div>

          {/* Navegação */}
          <nav className="flex lg:flex-col gap-1 p-2 overflow-x-auto lg:overflow-y-auto flex-1">
            {navItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  title={item.label}
                  onClick={() => setActiveTab(item.id)}
                  className={`flex items-center gap-3 rounded-xl px-3 py-2 text-left transition shrink-0 lg:shrink border ${
                    collapsed ? "lg:justify-center lg:px-0" : ""
                  } ${
                    active
                      ? "noc-nav-active"
                      : "text-slate-400 border-transparent hover:bg-white/5 hover:text-slate-200"
                  }`}
                >
                  <span className={active ? "noc-accent-text" : "text-slate-500"}>{item.icon}</span>
                  {!collapsed && (
                    <div className="min-w-0">
                      <div className="text-xs font-semibold truncate">{item.label}</div>
                      <div className="hidden lg:block text-[10px] text-slate-500 truncate">
                        {item.desc}
                      </div>
                    </div>
                  )}
                </button>
              );
            })}
          </nav>

          {!collapsed && (
            <div className="hidden lg:block border-t border-white/10 p-3">
              <div className="rounded-xl border border-white/10 bg-black/30 p-2.5 text-[11px]">
                <div className="flex items-center justify-between text-slate-400">
                  <span className="inline-flex items-center gap-1.5">
                    <Shield className="h-3.5 w-3.5 text-emerald-400" />
                    Sentinel SOC
                  </span>
                  <span className="font-mono text-[10px] font-bold noc-accent-text">v7.0</span>
                </div>
              </div>
            </div>
          )}
        </aside>
      )}

      {/* Conteúdo Principal */}
      <div
        className={`flex-1 flex flex-col min-h-screen transition-all duration-200 ${
          wallboardMode ? "" : collapsed ? "lg:pl-[70px]" : "lg:pl-64"
        }`}
      >
        {backendAlert && (
          <div className="bg-amber-950/90 border-b border-amber-500/40 px-5 py-2.5 flex items-center justify-between gap-3 text-xs text-amber-200 z-30">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0" />
              <span>{backendAlert}</span>
            </div>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="rounded-lg border border-amber-500/40 bg-amber-500/15 px-2.5 py-1 font-mono text-[11px] font-semibold text-amber-200 hover:bg-amber-500/25 shrink-0"
            >
              Recarregar
            </button>
          </div>
        )}

        {/* Barra Superior */}
        <header className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-black/60 px-5 py-3 backdrop-blur-md">
          <div>
            <h2 className="text-sm sm:text-base font-bold text-slate-100">
              {pageTitleMap[activeTab]}
            </h2>
            <p className="text-[11px] text-slate-500">
              {themeSettings.brandName} • {currentThemeName}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            {/* Badge Tático DEFCON clicável */}
            <button
              type="button"
              onClick={() => {
                setWallboardMode(false);
                setActiveTab("soc");
              }}
              title={socStatus?.reason || "Abrir Central Sentinel SOC"}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 font-mono text-[11px] font-bold transition ${
                (socStatus?.defcon ?? 5) <= 2
                  ? "border-rose-500/50 bg-rose-500/15 text-rose-300"
                  : (socStatus?.defcon ?? 5) === 3
                    ? "border-amber-500/45 bg-amber-500/15 text-amber-300"
                    : "border-emerald-500/35 bg-emerald-500/10 text-emerald-300"
              }`}
            >
              <ShieldAlert className="h-3.5 w-3.5" />
              <span>DEFCON {socStatus?.defcon ?? 5}</span>
            </button>

            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-black/50 px-2.5 py-1.5 text-xs text-slate-300 hover:border-white/25 hover:text-white"
              title="Paleta de Comandos (Ctrl+K)"
            >
              <Command className="h-3.5 w-3.5 noc-accent-text" />
              <span className="hidden md:inline font-mono text-[11px]">Ctrl+K</span>
            </button>

            <button
              type="button"
              onClick={() => setThemeModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-black/50 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:border-white/25"
              title="Abrir NOC Studio Pro (10 Temas OLED + Customização)"
            >
              <Palette className="h-3.5 w-3.5 noc-accent-text" />
              <span className="hidden md:inline">NOC Studio</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setSoundEnabled((prev) => {
                  const next = !prev;
                  if (next) playNocBeep("up");
                  return next;
                });
              }}
              title={soundEnabled ? "Silenciar alertas sonoros NOC" : "Ativar alertas sonoros NOC"}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition ${
                soundEnabled
                  ? "noc-nav-active"
                  : "border-white/10 bg-black/50 text-slate-400 hover:text-slate-200"
              }`}
            >
              {soundEnabled ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
            </button>

            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="relative inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-black/50 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:border-white/25"
            >
              <Bell className="h-3.5 w-3.5 noc-accent-text" />
              <span className="hidden sm:inline">Alertas</span>
              {unreadIncidents > 0 && (
                <span className="rounded-full bg-rose-500 px-1.5 font-mono text-[10px] font-bold text-white">
                  {unreadIncidents}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={toggleWallboard}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition ${
                wallboardMode
                  ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                  : "border-white/10 bg-black/50 text-slate-300 hover:text-white"
              }`}
            >
              {wallboardMode ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
              <span className="hidden sm:inline">{wallboardMode ? "Sair TV" : "Modo TV"}</span>
            </button>

            <div className="hidden 2xl:inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-black/50 px-2.5 py-1.5 font-mono text-xs text-slate-300">
              <Clock className="h-3.5 w-3.5 text-slate-500" />
              {nowClock}
            </div>

            {wsStatus === "disconnected" ? (
              <button
                type="button"
                onClick={() => monitorWsRef.current?.reconnectNow()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/45 bg-rose-500/15 px-2.5 py-1.5 font-mono text-xs font-semibold text-rose-200 hover:bg-rose-500/25"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Reconectar
              </button>
            ) : (
              <div
                className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 font-mono text-xs font-semibold ${
                  wsStatus === "connected"
                    ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-300"
                    : "border-amber-500/35 bg-amber-500/10 text-amber-300"
                }`}
              >
                {wsStatus === "connected" ? (
                  <>
                    <span className="relative flex h-2 w-2">
                      <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                      <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400" />
                    </span>
                    <Wifi className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Conectado</span>
                  </>
                ) : (
                  <>
                    <WifiOff className="h-3.5 w-3.5 animate-pulse" />
                    <span className="hidden sm:inline">Reconectando...</span>
                  </>
                )}
              </div>
            )}
          </div>
        </header>

        {/* Área Principal */}
        <main
          key={activeTab}
          className={`noc-tab-enter flex-1 p-5 sm:p-6 pb-14 w-full mx-auto relative z-10 ${
            wallboardMode ? "max-w-none" : "max-w-[1600px]"
          }`}
        >
          {activeTab === "overview" && (
            <OverviewView
              targets={targets}
              globalMos={globalMos}
              incidents={incidents}
              trafficSnap={trafficSnap}
              onNavigate={(tab) => setActiveTab(tab as ActiveTab)}
              onToggleWallboard={toggleWallboard}
            />
          )}
          {activeTab === "monitor" && (
            <LiveMonitor
              targets={targets}
              wsStatus={wsStatus}
              wallboardMode={wallboardMode}
              onQuickDiagnose={handleQuickDiagnose}
              onNotify={notify}
            />
          )}
          {activeTab === "soc" && (
            <SocSentinelView
              onInvestigateIp={handleQuickDiagnose}
              onBlockIp={(ip) => setBlockIpTarget(ip)}
              onDefconUpdated={setSocStatus}
              onNotify={notify}
            />
          )}
          {activeTab === "traffic" && (
            <TrafficView
              onInspectRemoteIp={handleQuickDiagnose}
              onMonitorRemoteIp={handleAddToMonitor}
              onBlockRemoteIp={(ip) => setBlockIpTarget(ip)}
              onNotify={notify}
            />
          )}
          {activeTab === "topology" && (
            <TopologyView
              monitorTargets={targets}
              lanDevices={lanDevices}
              onDiagnose={handleQuickDiagnose}
              onMtr={handleQuickMtr}
              onAddToMonitor={handleAddToMonitor}
            />
          )}
          {activeTab === "mtr" && <MtrLiveView initialTarget={mtrTarget} onNotify={notify} />}
          {activeTab === "lan" && (
            <LanScannerView
              onAddToMonitor={handleAddToMonitor}
              onScanPortsTarget={handleQuickDiagnose}
              onDevicesDiscovered={setLanDevices}
              onNotify={notify}
            />
          )}
          {activeTab === "speedtest" && <SpeedtestView onNotify={notify} />}
          {activeTab === "cloud_games" && (
            <CloudGamesView
              onAddToMonitor={handleAddToMonitor}
              onMtr={handleQuickMtr}
              onNotify={notify}
            />
          )}
          {activeTab === "watchlist" && <WatchlistView onNotify={notify} />}
          {activeTab === "diagnostics" && (
            <DiagnosticsSuite
              initialTarget={quickTarget}
              loadedReport={loadedReport}
              onReportConsumed={() => setLoadedReport(null)}
              onNotify={notify}
            />
          )}
          {activeTab === "console" && <ConsoleView />}
          {activeTab === "tools" && <ToolsView />}
          {activeTab === "history" && (
            <HistoryView onOpenReport={handleOpenHistoryReport} onNotify={notify} />
          )}
        </main>

        {/* Barra de Telemetria Inferior */}
        <footer className="sticky bottom-0 z-20 flex flex-wrap items-center justify-between gap-2 border-t border-white/10 bg-black/80 px-5 py-1.5 font-mono text-[11px] text-slate-400 backdrop-blur-md">
          <div className="flex items-center gap-3">
            <span className="font-bold noc-accent-text">{themeSettings.brandName} v7.0</span>
            <span className="hidden sm:inline text-slate-700">|</span>
            <button
              type="button"
              onClick={() => setThemeModalOpen(true)}
              className="hidden sm:inline hover:text-slate-200 transition"
            >
              Tema: <strong className="text-slate-200">{currentThemeName}</strong>
            </button>
          </div>

          <div className="flex items-center gap-4">
            {globalMos !== null && (
              <span className="hidden md:inline">
                MOS: <strong className="text-emerald-400">{globalMos.toFixed(2)}</strong>
              </span>
            )}
            <span>
              Tráfego:{" "}
              <strong className="text-cyan-300">↓ {trafficSnap.rx_mbps.toFixed(2)} Mbps</strong> /{" "}
              <strong className="text-emerald-400">↑ {trafficSnap.tx_mbps.toFixed(2)} Mbps</strong>
            </span>
            <span className="hidden sm:inline">
              Online:{" "}
              <strong className="text-emerald-400">
                {onlineSummary.online}/{onlineSummary.total}
              </strong>
            </span>
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              className="hidden md:inline rounded border border-white/10 bg-white/5 px-1.5 py-0.5 text-[10px] text-slate-300 hover:border-white/25"
            >
              Ctrl+K
            </button>
          </div>
        </footer>
      </div>

      {/* Drawer Translúcido NOC Studio Pro */}
      <ThemeStudioModal
        open={themeModalOpen}
        onClose={() => setThemeModalOpen(false)}
        settings={themeSettings}
        onChange={setThemeSettings}
        onNotify={notify}
      />

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        navActions={paletteNavActions}
        onSelectTheme={(theme) => setThemeSettings((prev) => ({ ...prev, theme }))}
        onOpenThemeStudio={() => setThemeModalOpen(true)}
        onToggleWallboard={toggleWallboard}
        onRunDiagnose={handleQuickDiagnose}
        onRunMtr={handleQuickMtr}
      />

      <AlertAndIncidentsDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        incidents={incidents}
        rules={alertRules}
        onRulesUpdated={setAlertRules}
        onIncidentsChanged={refreshIncidents}
        onNotify={notify}
      />

      <BlockIpModal
        ip={blockIpTarget}
        onClose={() => setBlockIpTarget(null)}
        onNotify={notify}
      />

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
