<div align="center">

# NetCore NOC — Titan Modular & Gaming Edition

### Central Full-Stack de Diagnóstico, Telemetria, Monitoramento Multi-Protocolo e Análise Gaming em Tempo Real via WebSockets — 100% compatível com Windows sem privilégios de Administrador.

<p>
  <img src="https://img.shields.io/badge/Version-6.0.0-00e5ff?style=for-the-badge&logo=semanticrelease&logoColor=000000" alt="Version 6.0.0" />
  <img src="https://img.shields.io/badge/Python-3.10+-3776AB?style=for-the-badge&logo=python&logoColor=white" alt="Python 3.10+" />
  <img src="https://img.shields.io/badge/FastAPI-Async-009688?style=for-the-badge&logo=fastapi&logoColor=white" alt="FastAPI" />
  <img src="https://img.shields.io/badge/React-18-0b1120?style=for-the-badge&logo=react&logoColor=61DAFB" alt="React 18" />
  <img src="https://img.shields.io/badge/TypeScript-5-0b1120?style=for-the-badge&logo=typescript&logoColor=3178C6" alt="TypeScript" />
  <img src="https://img.shields.io/badge/Tailwind_CSS-3-0b1120?style=for-the-badge&logo=tailwindcss&logoColor=38BDF8" alt="Tailwind CSS" />
  <img src="https://img.shields.io/badge/WebSockets-Real--Time-10b981?style=for-the-badge&logo=socketdotio&logoColor=white" alt="WebSockets" />
  <img src="https://img.shields.io/badge/SQLite-aiosqlite-0f172a?style=for-the-badge&logo=sqlite&logoColor=38BDF8" alt="SQLite" />
  <img src="https://img.shields.io/badge/API_Routes-54-a855f7?style=for-the-badge&logo=openapiinitiative&logoColor=white" alt="54 API Routes" />
  <img src="https://img.shields.io/badge/OLED-Ready_%23000000-000000?style=for-the-badge&logo=displaylink&logoColor=22d3ee" alt="OLED Ready" />
  <img src="https://img.shields.io/badge/License-MIT-22c55e?style=for-the-badge" alt="License MIT" />
</p>

<p>
  <a href="#visao-geral">Visão Geral</a> •
  <a href="#preview">Preview</a> •
  <a href="#arquitetura">Arquitetura</a> •
  <a href="#funcionalidades">Funcionalidades</a> •
  <a href="#noc-studio--temas">NOC Studio & Temas</a> •
  <a href="#instalacao">Instalação</a> •
  <a href="#api--websockets">API & WebSockets</a>
</p>

</div>

---

<a id="visao-geral"></a>
## Visão Geral

O **NetCore NOC** é uma suíte corporativa e gamer de observabilidade e diagnóstico de rede projetada para rodar localmente no **Windows 10/11 (PowerShell)** sem exigir privilégios elevados de Administrador. Ele combina um motor assíncrono em **FastAPI + asyncio** com um dashboard modular de **60 FPS** em **React + TypeScript + Tailwind + Recharts**, oferecendo desde monitoramento multi-protocolo ilimitado (`ICMP`, `TCPing` e `HTTP/HTTPS`) até detecção real de **NAT via STUN UDP (RFC 5389)**, **Speedtest com Bufferbloat**, **MTR Ao Vivo**, **Scanner LAN/ARP/OUI/WoL**, **Auditoria DNS/DoH/SPF/DMARC**, **Dual-Stack IPv4 vs IPv6** e **10 temas profissionais** incluindo **OLED True Black (`#000000`)**.

---

<a id="preview"></a>
## Preview

> Coloque os screenshots do seu ambiente na pasta [`docs/screenshots/`](docs/screenshots/) com os nomes abaixo para exibição automática no GitHub.

| Visão Geral Executiva (OLED True Black) | Monitor Ao Vivo — Grid Modular & Multi-Protocolo |
| :---: | :---: |
| ![Visão Geral OLED](docs/screenshots/overview-oled.png) | ![Monitor Modular](docs/screenshots/monitor-modular.png) |
| *Score de Saúde (0–100), MOS Score VoIP/Games, Throughput, WAN Tracker e KPIs arrastáveis.* | *Drag-and-Drop, cards 1x/2x, Pin, Tabela NOC com sparklines, ICMP/TCPing/HTTP e SLA %.* |

| Central Gaming (STUN NAT) & Speedtest Bufferbloat | Topologia Visual & NOC Studio Pro (10 Temas) |
| :---: | :---: |
| ![Gaming e Speedtest](docs/screenshots/gaming-nat-speedtest.png) | ![Topologia e Temas](docs/screenshots/topology-themes.png) |
| *Detecção real de NAT via STUN UDP, Matriz de 12 servidores FPS/Cloud e Speedtest com nota A+–F.* | *Mapa SVG interativo com pulsos de latência e Drawer translúcido NOC Studio Pro ao vivo.* |

---

<a id="arquitetura"></a>
## Arquitetura

```mermaid
flowchart LR
    subgraph FE["Frontend — React 18 + TypeScript + Vite + Recharts"]
        UI["Workspace Modular 60 FPS\n(13 Abas + Drag-and-Drop + NOC Studio Pro)"]
        WSClient["ResilientWebSocket\n(Exponential Backoff 1s→30s + Fallback)"]
        RESTClient["HTTP Client\n(GZip + Polling Zero-Waste 4s)"]
        UI --> WSClient
        UI --> RESTClient
    end

    subgraph BE["Backend — FastAPI Async (54 Rotas) + Uvicorn"]
        GW["GZipMiddleware + CORS + TTLCache\n(WHOIS / OUI / rDNS)"]
        SEM["asyncio.Semaphore(30)\nExecução Assíncrona Windows PT-BR/EN-US"]
        WSClient <-->|"WS /ws/monitor · /ws/mtr · /ws/speedtest · /ws/traffic"| GW
        RESTClient <-->|"REST /api/*"| GW
        GW --> SEM
    end

    subgraph ENGINES["Motores de Rede (Sem Privilégios de Admin)"]
        M1["Monitor Multi-Protocolo\nICMP · TCPing · HTTP · MOS · Gamer"]
        M2["MTR Ao Vivo & Speedtest\nBufferbloat A+–F · Fallbacks HTTP"]
        M3["Gaming & IPv6\nSTUN UDP NAT · Dual-Stack IPv4/IPv6"]
        M4["LAN & WAN\nipconfig · ARP · OUI · WoL · WAN Tracker"]
        M5["Diagnóstico & Segurança\nDoH Hijack · 6x DNS · SPF/DMARC · MTU · BGP · Netstat"]
        SEM --> M1
        SEM --> M2
        SEM --> M3
        SEM --> M4
        SEM --> M5
    end

    DB[("SQLite Assíncrono\n(diagnostics.db via aiosqlite)\ndiagnostics · monitor_targets\nincidents · alert_rules\nwatchlist · wan_history")]
    BE <--> DB
```

---

<a id="funcionalidades"></a>
## Funcionalidades (v6.0 — Titan Modular & Gaming Edition)

| Módulo | Destaques Técnicos |
| :--- | :--- |
| **Visão Geral Executiva** | Score de Saúde da Rede (`0–100`), **MOS Score** global, Throughput `↓/↑`, IP Público + NAT/CGNAT, Próximo SSL a vencer, Últimos 5 Incidentes, WAN Tracker e KPIs arrastáveis. |
| **Monitor Ao Vivo Modular** | Drag-and-Drop (`GripVertical`), redimensionamento `1x/2x`, Pin, Modal Foco, **3 modos** (*Grid*, *Tabela NOC com Sparklines*, *Mini-Tiles*), janela `30s/60s/5min`, **ICMP + TCPing + HTTP**, Bulk Add, Comparador Multi-Alvo, **SLA %**, **MOS** e **Nota Gamer (`S–D`)**. |
| **Gaming & Cloud Pro** | **Detector Real de NAT via STUN UDP (RFC 5389)**, Matriz de 12 servidores (*FPS/Competitivo*, *Consoles*, *Cloud BR*) com Lag Spikes e Burst Loss + **Verificador de Portas Gamer**. |
| **Speedtest & Bufferbloat** | Streaming HTTP assíncrono com múltiplos servidores de fallback, mini-log em tempo real, medição paralela Idle/DL/UL e nota de Bufferbloat (`A+` a `F`). |
| **MTR Ao Vivo (WebSocket)** | Descoberta de saltos (`tracert`) + pings paralelos a cada 1s com diferenciação automática entre **perda real** vs **ICMP rate-limit**. |
| **Diagnóstico Completo** | **11 módulos em paralelo**: Ping, DNS Benchmark, **DNS Hijacking (DoH)**, **Propagação 6x DNS + SPF/DMARC/MX**, **Dual-Stack IPv4 vs IPv6**, Port Scan TCP, **WHOIS + BGP/RIR**, HTTP/SSL, **Path MTU Discovery**, Segurança HTTP e Traceroute + Exportação `.md`, `.json` e PDF. |
| **Tráfego & Conexões** | Modo *Zero-Waste* por interface (`psutil`), gráfico RX/TX ao vivo, tabela `netstat -ano` paginada com nome do processo e atalhos **Monitorar IP** / **Diagnosticar**. |
| **Rede Local (LAN) & WAN** | Parse `ipconfig /all` (PT-BR/EN-US), Scanner `/24` + `arp -a` + rDNS + Dicionário OUI, **Wake-on-LAN (UDP porta 9)** e **Histórico de Troca de IP Público (WAN Tracker)**. |
| **Topologia, Watchlist & Console** | Mapa SVG interativo com zoom/pan, **Watchlist & SSL** estilo Statuspage, **Console NOC whitelisted** (`noc@netcore:~$`), **Calculadora IPv4 CIDR/VLSM + IPv6 (RFC 5952)**, Alertas/Incidentes, Som Web Audio, **Modo TV** e **Command Palette (`Ctrl+K`)**. |

<details>
<summary><strong>1. Grid Modular Arrastável & Monitoramento Multi-Protocolo (60 FPS)</strong></summary>

- **Workspace Dinâmico:** Reordene cards livremente com Drag-and-Drop nativo otimizado, alterne entre tamanho **1x** e **2x**, fixe alvos críticos no topo (**Pin**), abra qualquer alvo no **Modal Foco** e salve tudo automaticamente no `localStorage` (com botão **Resetar Layout**).
- **3 Modos de Visualização:** *Grid Modular* (`React.memo`), *Tabela NOC Ultra-Compacta* (com sparklines SVG inline para monitorar 20–50 alvos sem queda de FPS) e *Mini-Tiles* (painel estilo LEDs).
- **Multi-Protocolo Persistido no SQLite:** Escolha entre **ICMP Ping**, **TCPing** (handshake TCP em porta customizada como `443`, `27015`, `8291` para hosts que bloqueiam ICMP) ou **HTTP/HTTPS** (status code + TTFB), com grupos/tags, intervalos individuais (`1s`, `2s`, `5s`) e **Importação em Lote (Bulk Add)**.
- **Analytics Avançados:** Cálculo em tempo real de **SLA (%)**, **MOS Score (ITU-T G.107 E-Model)**, **Lag Spikes**, **Burst Loss**, **Nota Gamer (`S–D`)**, **Comparador Multi-Alvo** (2 a 5 curvas sobrepostas) e exportação de relatório SLA em `.md` e `.json`.

</details>

<details>
<summary><strong>2. Central Gaming & Performance Competitiva</strong></summary>

- **Detector Real de Tipo de NAT (STUN UDP):** Executa Binding Requests RFC 5389 em `stun.l.google.com:19302` e `stun.cloudflare.com:3478` pela mesma porta UDP local para identificar **NAT Aberto**, **NAT Moderado (Cone NAT)**, **NAT Estrito (Simétrico)** e **CGNAT**, detalhando o impacto em matchmaking, party/voz e P2P.
- **Matriz Competitiva (12 Servidores):** Classifica em paralelo **FPS / Competitivo** (Valve/CS2 SP, Riot/Valorant/LoL, Fortnite/AWS SP, Apex/EA), **Consoles & Plataformas** (PSN, Xbox Live, Steam, Discord Voice BR) e **Cloud BR** (AWS São Paulo, Google Cloud SP, Azure Brazil, Cloudflare), com atalhos de 1 clique para **Fixar no Monitor** ou **Rodar MTR**.
- **Verificador de Portas Gamer:** Presets prontos para Steam/CS2, PSN, Xbox Live, Minecraft, FiveM/GTA RP e Assetto Corsa.

</details>

<details>
<summary><strong>3. Speedtest + Bufferbloat & MTR Ao Vivo</strong></summary>

- **Speedtest Real (`/ws/speedtest`):** Streaming HTTP assíncrono (Cloudflare Speed com fallbacks OVH, Hetzner, GitHub, Postman Echo e HTTPBin), mini-log de etapas em tempo real, velocímetro SVG animado, latência Idle / Download / Upload e nota de **Bufferbloat (`A+` a `F`)**.
- **MTR Ao Vivo (`/ws/mtr`):** Descobre saltos (`tracert -d -h 25 -w 800`), dispara pings paralelos a cada 1s para todos os saltos e distingue automaticamente **perda real de pacotes** vs **ICMP rate-limit** em roteadores intermediários.

</details>

<details>
<summary><strong>4. Suíte de Diagnóstico Completo (11 Módulos Paralelos)</strong></summary>

- **Dual-Stack IPv4 vs IPv6:** Compara latência real de handshake TCP em `AF_INET` vs `AF_INET6`.
- **Detector de DNS Hijacking (DoH):** Compara resolução DNS local com **Cloudflare DoH** (`1.1.1.1`) e **Google DoH** (`dns.google`) para alertar bloqueios, sinkholes ou interceptação.
- **Propagação DNS (6 Resolvedores) & Auditoria de E-mail:** Consulta simultânea em Cloudflare, Google, Quad9, OpenDNS, AdGuard e Level3 + validação de **MX**, **SPF** e **DMARC** contra spoofing.
- **Path MTU Discovery:** Busca binária ICMP com flag Don't Fragment (`ping -n 1 -f -l`) entre 1200 e 1500 bytes (identificando Ethernet 1500, PPPoE 1492 ou VPN/túnel).
- **WHOIS + BGP / RIR:** IP resolvido, ASN, Organização, ISP, geolocalização, **Prefixo BGP anunciado** e **RIR** (LACNIC/ARIN/RIPE/APNIC) com cache TTL.
- **Port Scan TCP, HTTP/SSL & Segurança HTTP:** Auditoria de `HSTS`, `CSP`, `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, TLS e alerta SSL `< 30` dias.
- **Exportações:** Relatório técnico em **Markdown** (Copiar + Baixar `.md`), **JSON** e **Imprimir / PDF** (`@media print` limpo), além de histórico pesquisável em SQLite.

</details>

<details>
<summary><strong>5. Tráfego Zero-Waste, Rede Local (LAN), Topologia, Watchlist, Console & Ferramentas</strong></summary>

- **Tráfego & Conexões:** Throughput por interface específica via WebSocket apenas quando a aba está aberta (*Zero-Waste*) + tabela `netstat -ano` paginada com nome do processo e botões **Monitorar IP** e **Diagnosticar**.
- **Rede Local (LAN) & WAN Tracker:** `ipconfig /all` (PT-BR/EN-US), IP Público Dual-Stack, Detector de NAT/CGNAT, Scanner `/24` + `arp -a` + rDNS + Dicionário OUI, **Wake-on-LAN (UDP 9)** e histórico de trocas de IP público salvo em `wan_history`.
- **Topologia Visual Interativa:** Mapa SVG com zoom/arrastar conectando *Este PC → Gateway + Dispositivos LAN → WAN → Alvos Monitorados* com linhas animadas pela latência.
- **Watchlist & SSL, Console NOC & Canivete Suíço:** Monitor de serviços com barras estilo Statuspage, terminal whitelisted (`ping`, `tracert`, `nslookup`, `whois`, `ipconfig`, `arp`, `netstat`, `route`), Calculadora **IPv4 (CIDR/VLSM + binário)** e **IPv6 (RFC 5952 + `/64`)**, Conversor IP, Consulta OUI, Tempo de Transferência, **Central de Alertas/Incidentes**, **Som NOC (Web Audio API)**, **Modo TV (Wallboard)** e **Command Palette (`Ctrl+K`)**.

</details>

---

<a id="noc-studio--temas"></a>
## NOC Studio Pro — 10 Temas & Personalização Extrema

O **NOC Studio Pro** abre em um **Drawer lateral translúcido** que permite visualizar todas as mudanças ao vivo por trás do painel. Todas as preferências (incluindo o layout drag-and-drop) são persistidas em `localStorage` e exportáveis em um único arquivo de **Backup/Restauração `.json`**.

| # | Tema | Fundo | Paleta de Destaque | Perfil |
| :-: | :--- | :---: | :--- | :--- |
| 1 | **OLED True Black** *(Padrão)* | `#000000` | Ciano / Esmeralda | Preto absoluto + bordas cirúrgicas 1px |
| 2 | **Obsidian Emerald** | `#09090b` | Ciano / Esmeralda | Visual NOC clássico de alto contraste |
| 3 | **Monochrome Pro** | `#070708` | Branco Puro / Grafite | Estética cirúrgica estilo Linear / Bloomberg |
| 4 | **Cyberpunk Neon** | `#0a0514` | Magenta / Ciano | Roxo profundo com acentos neon |
| 5 | **Matrix Terminal** | `#020602` | Verde Fósforo | Terminal clássico hacker |
| 6 | **Synthwave Pulse** | `#0f0728` | Violeta / Âmbar | Azul-meia-noite retrô-futurista |
| 7 | **Crimson SOC** | `#0c0a09` | Vermelho Tático / Laranja | Sala de operações de cibersegurança |
| 8 | **Arctic Frost** | `#0b1120` | Azul Gelo / Índigo | Slate frio ultra-clean |
| 9 | **Amber Mainframe** | `#090704` | Âmbar Retrô | Carvão escuro estilo mainframe |
| 10 | **Nordic Slate** | `#1b212c` | Azul Polar / Verde Sálvia | Paleta Nord confortável para turnos longos |

**Controles em Tempo Real:** Accent Override (Color Picker + 10 swatches) • 4 Estilos de Superfície (*Flat Técnico*, *OLED Hairline*, *Glassmorphism*, *Neon Glow*) • Escala de Fonte (`90%`, `100%`, `110%`) • 3 Estilos de Fonte Técnica • Raio das Bordas (`2px`, `6px`, `12px`) • Densidade (*Normal* vs *Compacta*) • Textura (*Nenhuma*, *Grid*, *Dot Matrix*, *Scanlines*) • **Sidebar Colapsável** • **Branding Customizável** • **Aba Inicial Padrão** • **Backup/Restauração `.json`**.

---

<a id="instalacao"></a>
## Instalação & Execução Rápida (Quick Start)

### Pré-requisitos
- **Windows 10 / 11** (PowerShell — sem necessidade de executar como Administrador)
- **Python 3.10+** no PATH
- **Node.js 18+** (com `npm`)

### Passo a Passo

```powershell
git clone https://github.com/AlanJacksonx/NetCore-NOC.git
cd NetCore-NOC
.\start.ps1
```

O script [`start.ps1`](start.ps1) automatiza todo o ambiente:
1. Encerra automaticamente qualquer processo antigo ocupando as portas `8000` ou `5173`.
2. Cria `backend\.venv` e instala/sincroniza `backend\requirements.txt`.
3. Executa `npm install` em `frontend\` caso `node_modules` ainda não exista.
4. Inicia o Backend FastAPI e o Frontend Vite simultaneamente.

### Acessos Locais
- **Interface NOC (Frontend):** `http://127.0.0.1:5173`
- **Documentação Interativa da API (Swagger / OpenAPI):** `http://127.0.0.1:8000/docs`

---

<a id="api--websockets"></a>
## Referência Rápida da API & WebSockets

### WebSockets em Tempo Real
| Rota | Descrição |
| :--- | :--- |
| `WS /ws/monitor` | Stream 1s de todos os alvos (ICMP/TCPing/HTTP, SLA, MOS, Nota Gamer, Spikes) + eventos de incidentes. |
| `WS /ws/mtr?target=<host>` | Descoberta de rota (`tracert`) + sondagem contínua 1s com análise perda real vs ICMP rate-limit. |
| `WS /ws/speedtest?ping_target=1.1.1.1` | Speedtest DL/UL + latência sob carga + logs em tempo real + nota Bufferbloat (`A+`–`F`). |
| `WS /ws/traffic?interface=ALL` | Throughput em tempo real (RX/TX KB/s, Mbps, pkt/s) por interface (*Modo Zero-Waste*). |

### Principais Endpoints REST (`54 rotas`)
| Método & Rota | Descrição |
| :--- | :--- |
| `GET /api/health` | Status do serviço, versão (`6.0.0`) e lista de rotas registradas. |
| `POST /api/monitor/targets` / `.../bulk` | Adiciona alvos individuais (ICMP/TCP/HTTP) ou em lote persistidos no SQLite. |
| `POST /api/gaming/nat-test` | Teste real de tipo de NAT e CGNAT via STUN UDP (RFC 5389). |
| `POST /api/diagnostics/cloud-games` | Matriz paralela de 12 servidores FPS, Consoles e Cloud BR. |
| `POST /api/diagnostics/dual-stack` | Compara conectividade e latência real IPv4 vs IPv6. |
| `POST /api/diagnostics/dns-hijack` | Compara DNS local com Cloudflare DoH e Google DoH. |
| `POST /api/diagnostics/dns-audit` | Propagação em 6 resolvedores globais + auditoria MX / SPF / DMARC. |
| `POST /api/diagnostics/mtu` / `http-security` | Path MTU Discovery (`ping -f -l`) e auditoria de cabeçalhos HTTP/SSL. |
| `GET /api/lan/interfaces` · `POST /api/lan/scan` · `wol` | Interfaces locais, Scanner `/24` + ARP + OUI e Magic Packet Wake-on-LAN. |
| `GET /api/wan/history` · `POST /api/wan/check` | Histórico automático de trocas de IP público (SQLite). |
| `GET/POST /api/watchlist` · `POST /api/console/exec` | Watchlist de serviços/SSL e executor seguro whitelisted do Console NOC. |
| `GET /api/config/export` · `POST /api/config/import` | Exportação e restauração portátil de perfil completo `.json`. |

---

## Estrutura do Projeto

```text
NetCore-NOC/
├── backend/
│   ├── app/
│   │   ├── main.py                 # FastAPI app (54 rotas, GZipMiddleware, Lifespan)
│   │   ├── models.py               # Schemas Pydantic v6.0
│   │   ├── database.py             # SQLite assíncrono (6 tabelas com migração segura)
│   │   └── services/
│   │       ├── cache.py            # Cache em memória com TTL (WHOIS, OUI, rDNS)
│   │       ├── console.py          # Executor whitelisted seguro do Console NOC
│   │       ├── diagnostics.py      # Ping, DNS, Port Scan, WHOIS+BGP, MTU, HTTP/SSL
│   │       ├── gaming.py           # STUN UDP NAT Test + Matriz Gaming & Cloud
│   │       ├── lan.py              # ipconfig /all, Scanner /24, ARP, rDNS, WoL
│   │       ├── monitor.py          # Multi-Protocolo (ICMP/TCP/HTTP), MOS, SLA, Gamer
│   │       ├── mtr.py              # MTR Ao Vivo via WebSocket
│   │       ├── network_utils.py    # Subprocessos Windows PT-BR/EN-US & sanitização
│   │       ├── oui_vendors.py      # Dicionário OUI embutido + LAA
│   │       ├── pro_tools.py        # DoH Hijack, 6x DNS/SPF/DMARC, Dual-Stack IPv4/IPv6
│   │       ├── speedtest.py        # Speedtest + Bufferbloat com fallbacks e logs
│   │       ├── traffic.py          # Throughput psutil por interface & netstat -ano
│   │       ├── wan_tracker.py      # Monitor periódico de troca de IP público
│   │       └── watchlist.py        # Watchlist de serviços, Uptime & SSL
│   └── requirements.txt
├── frontend/
│   ├── src/
│   │   ├── App.tsx                 # Shell NOC, Sidebar colapsável, Ctrl+K, Status Bar
│   │   ├── index.css               # Engine CSS Variables (10 temas + 4 superfícies)
│   │   ├── components/             # 15 componentes modulares (Overview, LiveMonitor, Gaming...)
│   │   ├── services/api.ts         # ResilientWebSocket (Backoff) + API client tipado
│   │   ├── types/network.ts        # Tipos TypeScript sincronizados com Pydantic
│   │   └── utils/                  # NOC Studio theme engine, Markdown/JSON export, Web Audio
│   ├── package.json
│   └── vite.config.ts
├── docs/
│   └── screenshots/                # Prints do dashboard para o README
├── start.ps1                       # Inicializador automático Windows PowerShell
├── LICENSE                         # Licença MIT (2026)
├── .gitignore
└── README.md
```

---

<div align="center">

Desenvolvido por **[Alan Jackson](https://github.com/AlanJacksonx)** • Distribuído sob licença [MIT](LICENSE).

</div>
