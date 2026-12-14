<div align="center">

# NetCore NOC — Sentinel SOC & Anomaly Defense Edition

### Plataforma Full-Stack de Monitoramento NOC, Defesa Ativa SOC, Detecção Estatística de Anomalias e Performance Gaming em Tempo Real via WebSockets — 100% compatível com Windows sem privilégios de Administrador.

<p>
  <img src="https://img.shields.io/badge/Version-7.0.0-00e5ff?style=for-the-badge&logo=semanticrelease&logoColor=000000" alt="Version 7.0.0" />
  <img src="https://img.shields.io/badge/Python-3.10+-3776AB?style=for-the-badge&logo=python&logoColor=white" alt="Python 3.10+" />
  <img src="https://img.shields.io/badge/FastAPI-Async-009688?style=for-the-badge&logo=fastapi&logoColor=white" alt="FastAPI" />
  <img src="https://img.shields.io/badge/React-18-0b1120?style=for-the-badge&logo=react&logoColor=61DAFB" alt="React 18" />
  <img src="https://img.shields.io/badge/TypeScript-5-0b1120?style=for-the-badge&logo=typescript&logoColor=3178C6" alt="TypeScript" />
  <img src="https://img.shields.io/badge/Tailwind_CSS-3-0b1120?style=for-the-badge&logo=tailwindcss&logoColor=38BDF8" alt="Tailwind CSS" />
  <img src="https://img.shields.io/badge/WebSockets-Real--Time-10b981?style=for-the-badge&logo=socketdotio&logoColor=white" alt="WebSockets" />
  <img src="https://img.shields.io/badge/SQLite-aiosqlite-0f172a?style=for-the-badge&logo=sqlite&logoColor=38BDF8" alt="SQLite" />
  <img src="https://img.shields.io/badge/SOC_%26_Z--Score-DEFCON_1--5-ef4444?style=for-the-badge&logo=hackthebox&logoColor=white" alt="SOC & Z-Score" />
  <img src="https://img.shields.io/badge/12_Themes_+_OLED-%23000000-000000?style=for-the-badge&logo=displaylink&logoColor=22d3ee" alt="12 Themes + OLED" />
  <img src="https://img.shields.io/badge/License-MIT-22c55e?style=for-the-badge" alt="License MIT" />
</p>

<p>
  <a href="#visao-geral">Visão Geral</a> •
  <a href="#preview">Preview</a> •
  <a href="#arquitetura">Arquitetura</a> •
  <a href="#seguranca--soc">Segurança & SOC</a> •
  <a href="#funcionalidades">Funcionalidades</a> •
  <a href="#noc-studio--temas">NOC Studio & Temas</a> •
  <a href="#instalacao">Instalação</a> •
  <a href="#api--websockets">API & WebSockets</a>
</p>

</div>

---

<a id="visao-geral"></a>
## Visão Geral

O **NetCore NOC v7.0 — Sentinel SOC & Anomaly Defense Edition** é uma plataforma unificada de **NOC (Network Operations Center)**, **SOC (Security Operations Center)** e **análise competitiva de redes/games**, projetada para operar nativamente no **Windows 10/11 (PowerShell)** sem exigir privilégios elevados de Administrador.

Combinando um backend assíncrono de alta performance (**FastAPI + asyncio + 60 rotas + SQLite**) com um frontend modular de **60 FPS** (**React 18 + TypeScript + Tailwind CSS + Recharts**), o sistema oferece desde monitoramento multi-protocolo arrastável (`ICMP`, `TCPing`, `HTTP/HTTPS`) até detecção real de **ARP Spoofing/MITM**, **Rogue Device Guard**, **Auditoria do Firewall Windows**, **Motor Estatístico Z-Score com nível DEFCON (1–5)**, **NAT via STUN UDP (RFC 5389)**, **Speedtest com Bufferbloat**, **MTR Ao Vivo** e **12 temas profissionais** incluindo **OLED True Black (`#000000`)**.

---

<a id="preview"></a>
## 📸 Preview da Interface

> Capturas reais em resolução **Full HD (`1920×1080`)** rodando no Windows com o tema **OLED True Black (`#000000`)** e telemetria WebSocket ao vivo.

| Visão Geral Executiva (OLED True Black) | Sentinel SOC — Radar DEFCON & Defesa Ativa |
| :---: | :---: |
| ![Visão Geral OLED](docs/screenshots/overview-oled.png) | ![Sentinel SOC Radar](docs/screenshots/sentinel-soc-radar.png) |
| *Score de Saúde (0–100), MOS Score VoIP/Games, Throughput, WAN Tracker e KPIs arrastáveis.* | *Radar Scanner SVG animado, ARP/MITM Watch, Rogue Guard, Firewall Windows e Anomalias Z-Score.* |

| Monitor Ao Vivo — Grid Modular & Multi-Protocolo | NOC Studio Pro — 12 Temas & Personalização ao Vivo |
| :---: | :---: |
| ![Monitor Modular](docs/screenshots/monitor-modular.png) | ![NOC Studio Pro Temas](docs/screenshots/noc-studio-themes.png) |
| *Drag-and-Drop, cards 1x/2x, Pin, Tabela NOC com sparklines, ICMP/TCPing/HTTP, SLA % e Nota Gamer.* | *Drawer translúcido com 12 temas curados (OLED True Black), Accent Override, 4 superfícies e Backup `.json`.* |

<details>
<summary><b>🖼️ Ver galeria completa de telas (todas as 15 capturas)</b></summary>

<br />

| Central Gaming & Cloud (STUN UDP NAT + Matriz) | Velocidade & Diagnóstico de Bufferbloat |
| :---: | :---: |
| ![Gaming & STUN NAT](docs/screenshots/gaming-nat.png) | ![Speedtest & Bufferbloat](docs/screenshots/speedtest-bufferbloat.png) |
| *Classificação real de NAT via STUN RFC 5389 (Cone/Estrito/CGNAT) e matriz paralela de 12 servidores.* | *Speedtest HTTP real com velocímetro, curva de velocidade vs latência sob carga e nota `A+` a `F`.* |

| MTR Ao Vivo (My Traceroute em Tempo Real) | Tráfego da Interface & Conexões Ativas (`netstat`) |
| :---: | :---: |
| ![MTR Ao Vivo](docs/screenshots/mtr-live.png) | ![Tráfego e Conexões](docs/screenshots/traffic-connections.png) |
| *Stream contínuo de saltos destacando gargalos e diferenciando perda real de ICMP rate-limit.* | *Throughput 1s (Modo Zero-Waste), seletor de interface e tabela `netstat -ano` com ações rápidas.* |

| Mapa de Topologia Visual Interativo | Rede Local (LAN), Interfaces, ARP/OUI & WAN |
| :---: | :---: |
| ![Topologia Visual](docs/screenshots/topology-visual.png) | ![Rede Local LAN](docs/screenshots/lan-scanner.png) |
| *Grafo interativo Este PC → Gateway → WAN → Alvos com latências ao vivo e inspeção por nó.* | *Interfaces Windows (`ipconfig`), scanner `/24`, identificação de fabricante MAC (OUI), WoL e WAN Tracker.* |

| Suíte de Diagnóstico Completo (8 Módulos) | Watchlist de Serviços, Uptime & Validade SSL |
| :---: | :---: |
| ![Diagnóstico Completo](docs/screenshots/diagnostics-suite.png) | ![Watchlist e SSL](docs/screenshots/watchlist-ssl.png) |
| *DNS Benchmark, DoH Hijacking, SPF/DMARC, Port Scan TCP, WHOIS/BGP, Dual-Stack IPv6, MTU e SSL.* | *Monitoramento contínuo de URLs críticas, histórico visual de uptime e alerta de expiração TLS.* |

| Console NOC Interativo (Whitelisted) | Canivete Suíço de Redes (IPv4/IPv6 & OUI) |
| :---: | :---: |
| ![Console NOC](docs/screenshots/console-noc.png) | ![Ferramentas de Rede](docs/screenshots/tools-suite.png) |
| *Terminal integrado seguro com comandos whitelisted, destaque de IPs/ms e chips de execução rápida.* | *Calculadoras CIDR/VLSM IPv4 e IPv6 (RFC 5952), conversor IP, consulta OUI e tempo de transferência.* |

| Histórico Local Persistido (SQLite) |
| :---: |
| ![Histórico SQLite](docs/screenshots/history-sqlite.png) |
| *Consulta, reabertura e exportação (`.md`, `.json`, PDF) de todos os diagnósticos armazenados no `diagnostics.db`.* |

</details>

---

<a id="arquitetura"></a>
## Arquitetura

```mermaid
flowchart LR
    subgraph FE["Frontend — React 18 + TypeScript + Vite + Recharts"]
        UI["Workspace Modular 60 FPS\n(14 Abas + Drag-and-Drop + NOC Studio Pro + HUD DEFCON)"]
        WSClient["ResilientWebSocket\n(Exponential Backoff 1s→30s + Conexão Direta Local)"]
        RESTClient["HTTP Client\n(GZip + Polling Zero-Waste)"]
        UI --> WSClient
        UI --> RESTClient
    end

    subgraph BE["Backend — FastAPI Async (60 Rotas) + Uvicorn"]
        GW["GZipMiddleware + CORS + TTLCache\n(WHOIS / OUI / rDNS)"]
        SEM["asyncio.Semaphore(30)\nExecução Assíncrona Windows PT-BR/EN-US"]
        WSClient <-->|"WS /ws/monitor · /ws/mtr · /ws/speedtest · /ws/traffic"| GW
        RESTClient <-->|"REST /api/*"| GW
        GW --> SEM
    end

    subgraph ENGINES["Motores de Rede & Defesa (Sem Privilégios de Admin)"]
        M0["Sentinel SOC & Z-Score\nARP/MITM · Rogue Guard · Firewall Audit · DEFCON 1–5"]
        M1["Monitor Multi-Protocolo\nICMP · TCPing · HTTP · MOS · SLA · Nota Gamer"]
        M2["MTR Ao Vivo & Speedtest\nBufferbloat A+–F · Fallbacks HTTP"]
        M3["Gaming & IPv6\nSTUN UDP NAT · Dual-Stack IPv4/IPv6"]
        M4["LAN & WAN\nipconfig · ARP · OUI · WoL · WAN Tracker"]
        M5["Diagnóstico & Segurança\nDoH Hijack · 6x DNS · SPF/DMARC · MTU · BGP · Netstat"]
        SEM --> M0
        SEM --> M1
        SEM --> M2
        SEM --> M3
        SEM --> M4
        SEM --> M5
    end

    DB[("SQLite Assíncrono (diagnostics.db via aiosqlite)\ndiagnostics · monitor_targets · incidents · alert_rules\nwatchlist · wan_history · security_events · trusted_devices")]
    BE <--> DB
```

---

<a id="seguranca--soc"></a>
## Destaque Especial: Sentinel SOC & Detecção de Anomalias (v7.0)

A nova aba **Segurança & SOC** transforma o NetCore NOC em uma central de defesa ativa para redes domésticas, escritórios e ambientes corporativos:

- **Detector Real de ARP Spoofing / MITM (`/api/soc/arp-watch`):** Monitora a tabela ARP (`arp -a`) e o MAC Address do **Gateway Padrão**, alertando imediatamente em caso de **troca súbita do MAC do Gateway** ou **MAC duplicado respondendo por múltiplos IPs** na mesma sub-rede.
- **Rogue Device Guard — Intrusos na LAN (`/api/soc/trusted-devices`):** Permite cadastrar dispositivos conhecidos como **Confiáveis** (persistidos na tabela SQLite `trusted_devices`). Qualquer MAC desconhecido na LAN é sinalizado como **Não Autorizado** com fabricante (OUI), IP e botões de 1 clique para **Confiar** ou **Investigar (Port Scan)**.
- **Auditoria Local & Firewall do Windows (`/api/soc/audit`):** Verifica em modo somente-leitura (sem Admin) os perfis **Domínio, Privado e Público** do Windows Defender Firewall (`netsh advfirewall`), cruza `netstat -ano` contra portas de alto risco expostas em `0.0.0.0`/`::` (`FTP`, `Telnet`, `RPC`, `SMB`, `RDP`, `VNC`, `Winbox`, `MySQL`, `PostgreSQL`), detecta padrões de **Flood / Port Scan (`SYN_SENT`)** e calcula uma **Nota de Postura (0–100)** com checklist acionável.
- **Mitigação em 1 Clique (Firewall Command Generator):** Botão **Bloquear IP** disponível no SOC e em *Tráfego & Conexões*, gerando comandos prontos para copiar para **Windows Firewall (PowerShell Admin)**, **MikroTik RouterOS**, **Linux UFW** e **iptables**.
- **Motor Estatístico Z-Score & Nível Global DEFCON (5 a 1):** Linha de base móvel ($\mu$ e $\sigma$) monitorando latência, burst loss e picos de upload; dispara alertas de anomalia quando **`Z-Score > 2.8`**, atualizando o **Badge DEFCON clicável** no topo, o **Radar Scanner SVG Animado** e a linha **Threat Pulse HUD** em DEFCON 1/2.

---

<a id="funcionalidades"></a>
## Catálogo Completo de Funcionalidades (v1.0 → v7.0)

| Módulo | Destaques Técnicos |
| :--- | :--- |
| **Visão Geral Executiva** | Score de Saúde (`0–100`), **MOS Score** global, Throughput `↓/↑`, IP Público + NAT/CGNAT, Próximo SSL a vencer, Últimos 5 Incidentes, WAN Tracker e 6 KPIs arrastáveis. |
| **Segurança & SOC (v7.0)** | Radar Scanner SVG, ARP Spoofing/MITM Watch, Rogue Device Guard, Auditoria Firewall + Portas de Risco (0–100), Motor Z-Score, **DEFCON 1–5**, Feed SOC filtrável + Exportação `.md`/`.json` e **Bloquear IP** (PS/MikroTik/UFW). |
| **Monitor Ao Vivo Modular** | Drag-and-Drop (`GripVertical`), `1x/2x`, Pin, Modal Foco, **3 modos** (*Grid*, *Tabela NOC com Sparklines*, *Mini-Tiles*), janela `30s/60s/5min`, **ICMP + TCPing + HTTP**, Bulk Add, Comparador Multi-Alvo, **SLA %**, **MOS** e **Nota Gamer (`S–D`)**. |
| **Gaming & Cloud Pro** | **Detector Real de NAT via STUN UDP (RFC 5389)**, Matriz de 12 servidores (*FPS/Competitivo*, *Consoles*, *Cloud BR*) com Lag Spikes e Burst Loss + **Verificador de Portas Gamer**. |
| **Speedtest & Bufferbloat** | Streaming HTTP assíncrono com múltiplos servidores de fallback, mini-log em tempo real, latência Idle/DL/UL e nota de Bufferbloat (`A+` a `F`). |
| **MTR Ao Vivo (WebSocket)** | Traceroute contínuo a cada 1s distinguindo automaticamente **perda real** vs **ICMP rate-limit**. |
| **Diagnóstico Completo** | **11 módulos em paralelo**: Ping, DNS Benchmark, **DNS Hijacking (DoH)**, **Propagação 6x DNS + SPF/DMARC/MX**, **Dual-Stack IPv4 vs IPv6**, Port Scan TCP, **WHOIS + BGP/RIR**, HTTP/SSL, **Path MTU Discovery**, Segurança HTTP e Traceroute + Exportação `.md`, `.json` e PDF. |
| **Tráfego, LAN & WAN** | Throughput por interface (*Zero-Waste*), tabela `netstat -ano` paginada com processos e **Bloquear IP**, `ipconfig /all`, Scanner `/24` + ARP + OUI, **Wake-on-LAN** e **WAN Tracker**. |
| **Topologia, Watchlist & Console** | Mapa SVG interativo, **Watchlist & SSL** estilo Statuspage, **Console NOC whitelisted**, Calculadoras **IPv4 (CIDR/VLSM)** e **IPv6 (RFC 5952)**, Alertas/Incidentes, Som Web Audio, **Modo TV** e **Command Palette (`Ctrl+K`)**. |

<details>
<summary><strong>1. Grid Modular Arrastável & Monitoramento Multi-Protocolo (60 FPS)</strong></summary>

- **Workspace Dinâmico:** Drag-and-Drop de cards no Monitor Ao Vivo e nos KPIs da Visão Geral, redimensionamento `1x/2x`, **Pin**, **Modal Foco** e persistência em `localStorage` (com botão **Resetar Layout**).
- **3 Modos de Visualização:** *Grid Modular* (`React.memo`), *Tabela NOC Ultra-Compacta* (sparklines SVG inline para 20–50 alvos a 60 FPS) e *Mini-Tiles* (painel estilo LEDs).
- **Multi-Protocolo Persistido no SQLite:** **ICMP Ping**, **TCPing** (handshake TCP em porta customizada) e **HTTP/HTTPS** (status + TTFB), com grupos/tags, intervalos individuais (`1s/2s/5s`), **Bulk Add**, **MOS Score (ITU-T G.107)**, **SLA (%)**, **Lag Spikes**, **Burst Loss**, **Nota Gamer (`S–D`)** e **Comparador Multi-Alvo**.

</details>

<details>
<summary><strong>2. Central Gaming, Speedtest Bufferbloat & MTR Ao Vivo</strong></summary>

- **STUN UDP NAT Test (RFC 5389):** Detecta **NAT Aberto**, **Moderado (Cone)**, **Estrito (Simétrico)** e **CGNAT** via `stun.l.google.com:19302` e `stun.cloudflare.com:3478`.
- **Matriz Gaming & Cloud (12 Servidores) + Portas Gamer:** Presets FPS/Competitivo, Consoles/Plataformas e Cloud BR + verificação TCP para Steam/CS2, PSN, Xbox, Minecraft, FiveM e Assetto Corsa.
- **Speedtest + Bufferbloat (`/ws/speedtest`):** Streaming HTTP com fallbacks automáticos, mini-log ao vivo, latência Idle/DL/UL e nota `A+` a `F`.
- **MTR Ao Vivo (`/ws/mtr`):** Sondagem contínua de todos os saltos diferenciando **perda real** vs **ICMP rate-limit**.

</details>

<details>
<summary><strong>3. Suíte de Diagnóstico Completo (11 Módulos) & Utilitários</strong></summary>

- **Dual-Stack IPv4 vs IPv6**, **DNS Hijacking (Cloudflare/Google DoH vs Local)**, **Propagação Global (6 resolvedores) + SPF/DMARC/MX**, **Path MTU Discovery (`ping -f -l`)**, **WHOIS + Prefixo BGP/RIR**, **Port Scan TCP** e **Segurança HTTP/SSL**.
- **Topologia Visual SVG**, **Watchlist & SSL**, **Console NOC whitelisted** (`noc@netcore:~$`), **Calculadoras IPv4 CIDR/VLSM & IPv6 RFC 5952**, Conversor IP, Consulta OUI, Tempo de Transferência, **Modo TV (Wallboard)** e **`Ctrl+K`**.

</details>

---

<a id="noc-studio--temas"></a>
## NOC Studio Pro — 12 Temas & Personalização Extrema

O **NOC Studio Pro** abre em um **Drawer lateral translúcido** com preview ao vivo do dashboard por trás, salvando tudo em `localStorage` e no **Backup/Restauração `.json`**.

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
| 10 | **Nordic Slate** | `#1b212c` | Azul Polar / Verde Sálvia | Paleta Nord para turnos longos |
| 11 | **Sentinel Stealth** *(Novo v7.0)* | `#030712` | Azul Tático / Aço Escovado | Preto fosco tático de defesa SOC |
| 12 | **Biohazard SOC** *(Novo v7.0)* | `#000000` | Verde-Lima Radioativo / Âmbar | Preto absoluto de alto alerta |

**Controles em Tempo Real:** Accent Override (Color Picker + 10 swatches) • 4 Estilos de Superfície (*Flat Técnico*, *OLED Hairline*, *Glassmorphism*, *Neon Glow*) • Escala de Fonte (`90%`, `100%`, `110%`) • 3 Estilos de Fonte Técnica • Raio das Bordas (`2px`, `6px`, `12px`) • Densidade (*Normal* vs *Compacta*) • Textura (*Nenhuma*, *Grid*, *Dot Matrix*, *Scanlines*) • **Threat Pulse (Alerta Visual DEFCON 1/2)** • **Sidebar Colapsável** • **Branding Customizável** • **Backup/Restauração `.json`**.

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
1. Encerra automaticamente processos antigos nas portas `8000` e `5173`.
2. Cria `backend\.venv` e instala/sincroniza `backend\requirements.txt`.
3. Executa `npm install` em `frontend\` caso `node_modules` não exista.
4. Sobe o Backend FastAPI, aguarda `/api/health` responder `ok` e inicia o Frontend Vite.

### Acessos Locais
- **Interface NOC/SOC (Frontend):** `http://127.0.0.1:5173`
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

### Principais Endpoints REST (`60 rotas`)
| Método & Rota | Descrição |
| :--- | :--- |
| `GET /api/health` | Status do serviço, versão (`7.0.0`) e lista de rotas registradas. |
| `GET /api/soc/arp-watch` · `audit` · `anomalies` | Detector ARP/MITM, Auditoria Firewall/Portas (0–100) e cálculo DEFCON 1–5 + Z-Score. |
| `GET/POST/DELETE /api/soc/trusted-devices` | Gerenciamento do Rogue Device Guard (dispositivos confiáveis da LAN no SQLite). |
| `POST /api/monitor/targets` / `.../bulk` | Adiciona alvos individuais (ICMP/TCP/HTTP) ou em lote persistidos no SQLite. |
| `POST /api/gaming/nat-test` · `.../cloud-games` | Teste real de NAT via STUN UDP (RFC 5389) e Matriz de 12 servidores FPS/Cloud. |
| `POST /api/diagnostics/dual-stack` · `dns-hijack` · `dns-audit` | IPv4 vs IPv6, DoH Hijacking e Propagação 6x DNS + SPF/DMARC/MX. |
| `POST /api/diagnostics/mtu` · `http-security` | Path MTU Discovery (`ping -f -l`) e auditoria de cabeçalhos HTTP/SSL. |
| `GET /api/lan/interfaces` · `POST /api/lan/scan` · `wol` | Interfaces locais, Scanner `/24` + ARP + OUI e Magic Packet Wake-on-LAN. |
| `GET /api/wan/history` · `GET/POST /api/watchlist` | Histórico de trocas de IP público (SQLite) e Watchlist de serviços/SSL. |
| `POST /api/console/exec` · `GET/POST /api/config/*` | Console NOC whitelisted e Backup/Restauração completa `.json`. |

---

## Estrutura do Projeto

```text
NetCore-NOC/
├── backend/
│   ├── app/
│   │   ├── main.py                 # FastAPI app (60 rotas, GZipMiddleware, Lifespan)
│   │   ├── models.py               # Schemas Pydantic v7.0
│   │   ├── database.py             # SQLite assíncrono (8 tabelas com migração segura)
│   │   └── services/
│   │       ├── anomaly.py          # Motor estatístico Z-Score (Latência, Burst Loss, Upload)
│   │       ├── soc.py              # Sentinel SOC (ARP/MITM, Rogue Guard, Firewall, DEFCON)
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
│   │   ├── App.tsx                 # Shell NOC/SOC, Badge DEFCON, Threat Pulse, Ctrl+K
│   │   ├── index.css               # Engine CSS Variables (12 temas + 4 superfícies + HUD)
│   │   ├── components/             # 17 componentes modulares (SocSentinel, BlockIp, LiveMonitor...)
│   │   ├── services/api.ts         # ResilientWebSocket (Backoff) + API client tipado
│   │   ├── types/network.ts        # Tipos TypeScript sincronizados com Pydantic
│   │   └── utils/                  # NOC Studio 12 temas, Markdown/JSON export, Web Audio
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
