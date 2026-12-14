from __future__ import annotations

from contextlib import asynccontextmanager
from typing import Optional

from fastapi import FastAPI, HTTPException, Query, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from pydantic import BaseModel, Field

from app.database import (
    acknowledge_all_incidents,
    add_watchlist_item,
    clear_incidents,
    clear_security_events,
    delete_diagnostic,
    delete_trusted_device,
    delete_watchlist_item,
    get_diagnostic,
    init_db,
    list_diagnostics,
    list_incidents,
    list_monitor_targets_db,
    list_security_events,
    list_trusted_devices,
    list_watchlist,
    save_diagnostic,
    upsert_trusted_device,
)
from app.models import (
    AddTargetRequest,
    AlertRules,
    BulkTargetsRequest,
    DiagnosticTargetRequest,
    DnsDiagnosticResult,
    FullDiagnosticReport,
    FullDiagnosticRequest,
    HistoryItemDetail,
    HistoryItemSummary,
    HttpSecurityResult,
    HttpSslResult,
    IncidentItem,
    LanInterfacesResponse,
    LanScanRequest,
    LanScanResponse,
    MonitorTargetState,
    PathMtuResult,
    PortScanRequest,
    PortScanResult,
    QuickPingResult,
    SaveDiagnosticRequest,
    TracerouteResult,
    WhoisGeoResult,
    WolRequest,
    WolResponse,
)
from app.services.diagnostics import (
    run_dns_diagnostic,
    run_full_diagnostic,
    run_http_security_check,
    run_http_ssl_check,
    run_path_mtu_discovery,
    run_port_scan,
    run_quick_ping,
    run_traceroute,
    run_whois_geo,
)
from app.services.console import execute_console_command
from app.services.lan import get_lan_interfaces, scan_lan_subnet, send_wol_packet
from app.services.monitor import monitor_manager
from app.services.mtr import run_mtr_websocket_session
from app.services.network_utils import detect_default_gateway
from app.services.oui_vendors import lookup_mac_vendor, normalize_mac
from app.services.gaming import run_gaming_cloud_matrix, run_stun_nat_test
from app.services.pro_tools import (
    run_dns_audit,
    run_dns_hijack_check,
    run_dual_stack_test,
)
from app.services.soc import get_soc_anomalies_and_defcon, run_arp_watch, run_soc_audit
from app.services.speedtest import run_speedtest_websocket_session
from app.services.traffic import (
    get_active_connections,
    get_traffic_snapshot,
    list_traffic_interfaces,
    run_traffic_websocket_session,
)
from app.services.wan_tracker import (
    check_wan_now,
    get_wan_history_payload,
    wan_tracker_scheduler,
)
from app.services.watchlist import (
    check_all_watchlist,
    check_single_watchlist_item,
    watchlist_scheduler,
)


class WatchlistCreateRequest(BaseModel):
    name: str = Field(..., min_length=1, max_length=80)
    url: str = Field(..., min_length=3, max_length=255)


class ConsoleExecRequest(BaseModel):
    command: str = Field(..., min_length=1, max_length=255)


class TrustedDeviceRequest(BaseModel):
    mac: str = Field(..., min_length=12, max_length=23)
    nickname: str = Field(..., min_length=1, max_length=64)
    ip: Optional[str] = None
    vendor: Optional[str] = None


@asynccontextmanager
async def lifespan(_app: FastAPI):
    await init_db()
    await monitor_manager.start()
    await watchlist_scheduler.start()
    await wan_tracker_scheduler.start()
    try:
        yield
    finally:
        await wan_tracker_scheduler.stop()
        await watchlist_scheduler.stop()
        await monitor_manager.stop()


app = FastAPI(
    title="NetCore NOC — Central de Diagnóstico de Rede em Tempo Real",
    version="7.0.0",
    lifespan=lifespan,
)

app.add_middleware(GZipMiddleware, minimum_size=500)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/health")
async def health() -> dict:
    route_paths = sorted({getattr(r, "path", "") for r in app.routes if getattr(r, "path", "")})
    return {
        "status": "ok",
        "service": "NetCore NOC",
        "version": "7.0.0",
        "routes": route_paths,
    }


# ---------------------------------------------------------------------------
# Rede Local / Gateway / Interfaces / Scanner / WoL (v1.0 + v2.0)
# ---------------------------------------------------------------------------

@app.get("/api/network/gateway")
async def get_default_gateway() -> dict:
    gw = await detect_default_gateway()
    return {"gateway": gw}


@app.get("/api/lan/interfaces", response_model=LanInterfacesResponse)
async def api_lan_interfaces() -> LanInterfacesResponse:
    return await get_lan_interfaces()


@app.post("/api/lan/scan", response_model=LanScanResponse)
async def api_lan_scan(req: LanScanRequest) -> LanScanResponse:
    return await scan_lan_subnet(req.cidr)


@app.post("/api/lan/wol", response_model=WolResponse)
async def api_lan_wol(req: WolRequest) -> WolResponse:
    try:
        return send_wol_packet(req.mac, req.broadcast, req.port)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except OSError as exc:
        raise HTTPException(status_code=500, detail=f"Erro ao enviar Magic Packet: {exc}") from exc


@app.get("/api/tools/oui/{mac}")
async def api_lookup_oui(mac: str) -> dict:
    norm = normalize_mac(mac)
    return {"mac": norm, "vendor": lookup_mac_vendor(norm)}


# ---------------------------------------------------------------------------
# Monitoramento Contínuo + WebSocket + Alertas & Incidentes
# ---------------------------------------------------------------------------

@app.get("/api/monitor/state")
async def get_monitor_state() -> dict:
    return monitor_manager.get_snapshot()


@app.post("/api/monitor/targets", response_model=MonitorTargetState)
async def add_monitor_target(req: AddTargetRequest) -> MonitorTargetState:
    try:
        return await monitor_manager.add_target(
            req.target,
            req.label,
            req.group_name,
            req.interval_seconds,
            req.protocol,
            req.port,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/monitor/targets/bulk")
async def add_monitor_targets_bulk(req: BulkTargetsRequest) -> dict:
    return await monitor_manager.add_targets_bulk(
        req.targets,
        req.group_name,
        req.interval_seconds,
    )


@app.post("/api/monitor/add-gateway", response_model=MonitorTargetState)
async def add_gateway_monitor_target() -> MonitorTargetState:
    state = await monitor_manager.add_gateway_target()
    if not state:
        raise HTTPException(
            status_code=404,
            detail="Não foi possível detectar o Gateway Padrão automaticamente.",
        )
    return state


@app.delete("/api/monitor/targets/{target_id}")
async def delete_monitor_target(target_id: str) -> dict:
    removed = await monitor_manager.remove_target(target_id)
    if not removed:
        raise HTTPException(status_code=404, detail="Alvo não encontrado.")
    return {"deleted": True, "id": target_id}


@app.post("/api/monitor/targets/{target_id}/toggle", response_model=MonitorTargetState)
async def toggle_monitor_target(target_id: str) -> MonitorTargetState:
    state = await monitor_manager.toggle_target(target_id)
    if not state:
        raise HTTPException(status_code=404, detail="Alvo não encontrado.")
    return state


@app.post("/api/monitor/targets/{target_id}/clear", response_model=MonitorTargetState)
async def clear_monitor_target(target_id: str) -> MonitorTargetState:
    state = await monitor_manager.clear_target(target_id)
    if not state:
        raise HTTPException(status_code=404, detail="Alvo não encontrado.")
    return state


@app.post("/api/monitor/pause-all")
async def pause_all_targets() -> dict:
    await monitor_manager.pause_all()
    return {"paused": True}


@app.post("/api/monitor/resume-all")
async def resume_all_targets() -> dict:
    await monitor_manager.resume_all()
    return {"paused": False}


@app.post("/api/monitor/clear-all")
async def clear_all_targets() -> dict:
    await monitor_manager.clear_all()
    return {"cleared": True}


@app.get("/api/alerts/rules", response_model=AlertRules)
async def api_get_alert_rules() -> AlertRules:
    return monitor_manager.get_rules()


@app.put("/api/alerts/rules", response_model=AlertRules)
async def api_update_alert_rules(rules: AlertRules) -> AlertRules:
    return await monitor_manager.set_rules(rules)


@app.get("/api/incidents", response_model=list[IncidentItem])
async def api_list_incidents(limit: int = Query(default=100, ge=1, le=500)) -> list[IncidentItem]:
    rows = await list_incidents(limit=limit)
    return [IncidentItem(**r) for r in rows]


@app.post("/api/incidents/ack")
async def api_ack_incidents() -> dict:
    await acknowledge_all_incidents()
    return {"acknowledged": True}


@app.delete("/api/incidents")
async def api_clear_incidents() -> dict:
    await clear_incidents()
    return {"cleared": True}


@app.websocket("/ws/monitor")
async def monitor_websocket(websocket: WebSocket) -> None:
    await monitor_manager.connect(websocket)
    try:
        while True:
            await websocket.receive_text()
    except WebSocketDisconnect:
        monitor_manager.disconnect(websocket)
    except Exception:
        monitor_manager.disconnect(websocket)


# ---------------------------------------------------------------------------
# WebSockets v2.0: MTR Ao Vivo & Speedtest + Bufferbloat
# ---------------------------------------------------------------------------

@app.websocket("/ws/mtr")
async def mtr_websocket(websocket: WebSocket, target: Optional[str] = Query(default=None)) -> None:
    await websocket.accept()
    try:
        resolved_target = target
        if not resolved_target:
            data = await websocket.receive_json()
            resolved_target = data.get("target")
        if not resolved_target:
            await websocket.send_json({"type": "mtr_error", "message": "Alvo não informado."})
            return
        await run_mtr_websocket_session(websocket, resolved_target)
    except ValueError as exc:
        try:
            await websocket.send_json({"type": "mtr_error", "message": str(exc)})
        except Exception:
            pass
    except WebSocketDisconnect:
        pass
    except Exception as exc:
        try:
            await websocket.send_json({"type": "mtr_error", "message": str(exc)})
        except Exception:
            pass


@app.websocket("/ws/speedtest")
async def speedtest_websocket(
    websocket: WebSocket,
    ping_target: str = Query(default="1.1.1.1"),
) -> None:
    await websocket.accept()
    try:
        await run_speedtest_websocket_session(websocket, ping_target=ping_target)
    except WebSocketDisconnect:
        pass
    except Exception:
        pass


# ---------------------------------------------------------------------------
# v3.0: Tráfego da Interface, Conexões Ativas, Watchlist & Console NOC
# ---------------------------------------------------------------------------

@app.websocket("/ws/traffic")
async def traffic_websocket(
    websocket: WebSocket,
    interface: str = Query(default="ALL"),
) -> None:
    await websocket.accept()
    try:
        await run_traffic_websocket_session(websocket, interface=interface)
    except WebSocketDisconnect:
        pass
    except Exception:
        pass


@app.get("/api/system/traffic/interfaces")
async def api_traffic_interfaces() -> dict:
    return {"interfaces": list_traffic_interfaces()}


@app.get("/api/system/traffic/snapshot")
async def api_traffic_snapshot() -> dict:
    return get_traffic_snapshot()


@app.get("/api/system/connections")
async def api_system_connections(
    state: Optional[str] = Query(default=None),
    search: Optional[str] = Query(default=None),
    limit: int = Query(default=250, ge=10, le=1000),
) -> dict:
    return await get_active_connections(state_filter=state, search=search, limit=limit)


@app.get("/api/watchlist")
async def api_list_watchlist() -> list[dict]:
    return await list_watchlist()


@app.post("/api/watchlist")
async def api_add_watchlist(req: WatchlistCreateRequest) -> dict:
    url = req.url.strip()
    if not url.startswith(("http://", "https://")):
        url = f"https://{url}"
    try:
        created = await add_watchlist_item(req.name, url)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"URL já cadastrada ou inválida: {exc}") from exc
    checked = await check_single_watchlist_item(created)
    return checked or created


@app.post("/api/watchlist/check")
async def api_check_watchlist() -> list[dict]:
    return await check_all_watchlist()


@app.delete("/api/watchlist/{item_id}")
async def api_delete_watchlist(item_id: int) -> dict:
    deleted = await delete_watchlist_item(item_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Serviço não encontrado na Watchlist.")
    return {"deleted": True, "id": item_id}


@app.post("/api/console/exec")
async def api_console_exec(req: ConsoleExecRequest) -> dict:
    return await execute_console_command(req.command)


# ---------------------------------------------------------------------------
# v4.0: Matriz Cloud & Games, DNS Hijacking DoH & Backup/Restauração
# ---------------------------------------------------------------------------

@app.post("/api/diagnostics/cloud-games")
async def api_cloud_games_matrix() -> dict:
    return await run_gaming_cloud_matrix()


@app.post("/api/gaming/nat-test")
async def api_gaming_nat_test() -> dict:
    return await run_stun_nat_test()


@app.post("/api/diagnostics/dual-stack")
async def api_dual_stack(req: DiagnosticTargetRequest) -> dict:
    try:
        return await run_dual_stack_test(req.target)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/diagnostics/dns-hijack")
async def api_dns_hijack(req: DiagnosticTargetRequest) -> dict:
    try:
        return await run_dns_hijack_check(req.target)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/diagnostics/dns-audit")
async def api_dns_audit(req: DiagnosticTargetRequest) -> dict:
    try:
        return await run_dns_audit(req.target)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/api/wan/history")
async def api_wan_history() -> dict:
    return await get_wan_history_payload()


@app.post("/api/wan/check")
async def api_wan_check() -> dict:
    return await check_wan_now()


# ---------------------------------------------------------------------------
# v7.0: Sentinel SOC — ARP/MITM, Rogue Guard, Firewall Audit, Anomalias & DEFCON
# ---------------------------------------------------------------------------

@app.get("/api/soc/arp-watch")
async def api_soc_arp_watch() -> dict:
    return await run_arp_watch()


@app.get("/api/soc/audit")
async def api_soc_audit() -> dict:
    return await run_soc_audit()


@app.get("/api/soc/anomalies")
async def api_soc_anomalies() -> dict:
    return await get_soc_anomalies_and_defcon()


@app.get("/api/soc/events")
async def api_soc_events(
    severity: Optional[str] = Query(default=None),
    limit: int = Query(default=100, ge=1, le=500),
) -> list[dict]:
    return await list_security_events(severity=severity, limit=limit)


@app.delete("/api/soc/events")
async def api_clear_soc_events() -> dict:
    await clear_security_events()
    return {"cleared": True}


@app.get("/api/soc/trusted-devices")
async def api_list_trusted_devices() -> list[dict]:
    return await list_trusted_devices()


@app.post("/api/soc/trusted-devices")
async def api_add_trusted_device(req: TrustedDeviceRequest) -> dict:
    norm = normalize_mac(req.mac)
    vendor = req.vendor or lookup_mac_vendor(norm)
    return await upsert_trusted_device(norm, req.nickname, req.ip, vendor)


@app.delete("/api/soc/trusted-devices/{mac}")
async def api_delete_trusted_device(mac: str) -> dict:
    norm = normalize_mac(mac)
    deleted = await delete_trusted_device(norm)
    if not deleted:
        raise HTTPException(status_code=404, detail="Dispositivo confiável não encontrado.")
    return {"deleted": True, "mac": norm}


@app.get("/api/config/export")
async def api_export_config() -> dict:
    targets = await list_monitor_targets_db()
    watchlist = await list_watchlist()
    rules = monitor_manager.get_rules().model_dump()
    return {
        "schema": "netcore-noc-profile-v4",
        "version": "4.0.0",
        "alert_rules": rules,
        "monitor_targets": targets,
        "watchlist": [{"name": w["name"], "url": w["url"]} for w in watchlist],
    }


@app.post("/api/config/import")
async def api_import_config(payload: dict) -> dict:
    imported_targets = 0
    imported_watchlist = 0

    if isinstance(payload.get("alert_rules"), dict):
        try:
            await monitor_manager.set_rules(AlertRules(**payload["alert_rules"]))
        except Exception:
            pass

    if isinstance(payload.get("monitor_targets"), list):
        for t in payload["monitor_targets"]:
            if isinstance(t, dict) and t.get("target"):
                try:
                    await monitor_manager.add_target(
                        str(t["target"]),
                        t.get("label"),
                        t.get("group_name") or "Core",
                        int(t.get("interval_seconds") or 1),
                    )
                    imported_targets += 1
                except Exception:
                    continue

    if isinstance(payload.get("watchlist"), list):
        for w in payload["watchlist"]:
            if isinstance(w, dict) and w.get("name") and w.get("url"):
                try:
                    await add_watchlist_item(str(w["name"]), str(w["url"]))
                    imported_watchlist += 1
                except Exception:
                    continue

    return {
        "ok": True,
        "imported_targets": imported_targets,
        "imported_watchlist": imported_watchlist,
    }


# ---------------------------------------------------------------------------
# Suíte de Diagnóstico Sob Demanda (v1.0 + v2.0: MTU & Segurança HTTP)
# ---------------------------------------------------------------------------

@app.post("/api/diagnostics/ping", response_model=QuickPingResult)
async def diagnostic_ping(req: DiagnosticTargetRequest) -> QuickPingResult:
    try:
        return await run_quick_ping(req.target)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/diagnostics/dns", response_model=DnsDiagnosticResult)
async def diagnostic_dns(req: DiagnosticTargetRequest) -> DnsDiagnosticResult:
    try:
        return await run_dns_diagnostic(req.target)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/diagnostics/ports", response_model=PortScanResult)
async def diagnostic_ports(req: PortScanRequest) -> PortScanResult:
    try:
        return await run_port_scan(req.target, req.ports, req.timeout)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/diagnostics/whois", response_model=WhoisGeoResult)
async def diagnostic_whois(req: DiagnosticTargetRequest) -> WhoisGeoResult:
    try:
        return await run_whois_geo(req.target)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/diagnostics/traceroute", response_model=TracerouteResult)
async def diagnostic_traceroute(req: DiagnosticTargetRequest) -> TracerouteResult:
    try:
        return await run_traceroute(req.target)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/diagnostics/http-ssl", response_model=HttpSslResult)
async def diagnostic_http_ssl(req: DiagnosticTargetRequest) -> HttpSslResult:
    try:
        return await run_http_ssl_check(req.target)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/diagnostics/mtu", response_model=PathMtuResult)
async def diagnostic_mtu(req: DiagnosticTargetRequest) -> PathMtuResult:
    try:
        return await run_path_mtu_discovery(req.target)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/diagnostics/http-security", response_model=HttpSecurityResult)
async def diagnostic_http_security(req: DiagnosticTargetRequest) -> HttpSecurityResult:
    try:
        return await run_http_security_check(req.target)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/diagnostics/full", response_model=FullDiagnosticReport)
async def diagnostic_full(req: FullDiagnosticRequest) -> FullDiagnosticReport:
    try:
        report = await run_full_diagnostic(req.target, req.ports, req.port_timeout)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    if req.auto_save:
        saved_id = await save_diagnostic(
            target=report.target,
            health_status=report.health_status,
            summary=report.summary,
            payload=report.model_dump(),
            created_at=report.created_at,
        )
        report.id = saved_id

    return report


# ---------------------------------------------------------------------------
# Histórico SQLite
# ---------------------------------------------------------------------------

@app.get("/api/history", response_model=list[HistoryItemSummary])
async def api_list_history(
    search: Optional[str] = Query(default=None),
    date: Optional[str] = Query(default=None),
    limit: int = Query(default=100, ge=1, le=500),
) -> list[HistoryItemSummary]:
    rows = await list_diagnostics(search=search, date_filter=date, limit=limit)
    return [HistoryItemSummary(**r) for r in rows]


@app.post("/api/history", response_model=HistoryItemSummary)
async def api_save_history(req: SaveDiagnosticRequest) -> HistoryItemSummary:
    item_id = await save_diagnostic(
        target=req.target,
        health_status=req.health_status,
        summary=req.summary,
        payload=req.payload,
        created_at=req.created_at,
    )
    saved = await get_diagnostic(item_id)
    if not saved:
        raise HTTPException(status_code=500, detail="Falha ao salvar diagnóstico.")
    return HistoryItemSummary(
        id=saved["id"],
        target=saved["target"],
        created_at=saved["created_at"],
        health_status=saved["health_status"],
        summary=saved["summary"],
    )


@app.get("/api/history/{item_id}", response_model=HistoryItemDetail)
async def api_get_history(item_id: int) -> HistoryItemDetail:
    item = await get_diagnostic(item_id)
    if not item:
        raise HTTPException(status_code=404, detail="Registro de diagnóstico não encontrado.")
    return HistoryItemDetail(**item)


@app.delete("/api/history/{item_id}")
async def api_delete_history(item_id: int) -> dict:
    deleted = await delete_diagnostic(item_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Registro de diagnóstico não encontrado.")
    return {"deleted": True, "id": item_id}
