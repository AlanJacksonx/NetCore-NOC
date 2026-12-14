from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional

import aiosqlite

DB_PATH = Path(__file__).resolve().parent.parent / "diagnostics.db"

DEFAULT_ALERT_RULES = {
    "latency_threshold_ms": 100.0,
    "packet_loss_threshold_pct": 10.0,
    "offline_consecutive_failures": 3,
}


async def init_db() -> None:
    """Inicializa e migra com segurança o banco SQLite sem apagar dados existentes."""
    async with aiosqlite.connect(DB_PATH) as db:
        await db.execute(
            """
            CREATE TABLE IF NOT EXISTS diagnostics (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                target TEXT NOT NULL,
                created_at TEXT NOT NULL,
                health_status TEXT NOT NULL,
                summary TEXT NOT NULL DEFAULT '',
                payload TEXT NOT NULL
            )
            """
        )
        await db.execute(
            "CREATE INDEX IF NOT EXISTS idx_diagnostics_target ON diagnostics (target)"
        )
        await db.execute(
            "CREATE INDEX IF NOT EXISTS idx_diagnostics_created_at ON diagnostics (created_at DESC)"
        )

        # v2.0: Tabela de incidentes do monitoramento em tempo real
        await db.execute(
            """
            CREATE TABLE IF NOT EXISTS incidents (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                target_id TEXT NOT NULL,
                target TEXT NOT NULL,
                label TEXT NOT NULL,
                event_type TEXT NOT NULL,
                severity TEXT NOT NULL,
                message TEXT NOT NULL,
                started_at TEXT NOT NULL,
                resolved_at TEXT,
                duration_seconds REAL,
                acknowledged INTEGER NOT NULL DEFAULT 0
            )
            """
        )
        await db.execute(
            "CREATE INDEX IF NOT EXISTS idx_incidents_started_at ON incidents (started_at DESC)"
        )

        # v2.0: Tabela de configurações / regras de alerta
        await db.execute(
            """
            CREATE TABLE IF NOT EXISTS alert_rules (
                id INTEGER PRIMARY KEY CHECK (id = 1),
                latency_threshold_ms REAL NOT NULL DEFAULT 100.0,
                packet_loss_threshold_pct REAL NOT NULL DEFAULT 10.0,
                offline_consecutive_failures INTEGER NOT NULL DEFAULT 3,
                updated_at TEXT NOT NULL
            )
            """
        )
        now_iso = datetime.now(timezone.utc).astimezone().isoformat()
        await db.execute(
            """
            INSERT OR IGNORE INTO alert_rules (
                id, latency_threshold_ms, packet_loss_threshold_pct, offline_consecutive_failures, updated_at
            ) VALUES (1, ?, ?, ?, ?)
            """,
            (
                DEFAULT_ALERT_RULES["latency_threshold_ms"],
                DEFAULT_ALERT_RULES["packet_loss_threshold_pct"],
                DEFAULT_ALERT_RULES["offline_consecutive_failures"],
                now_iso,
            ),
        )

        # v3.0: Tabela Watchlist de Serviços, Uptime & SSL
        await db.execute(
            """
            CREATE TABLE IF NOT EXISTS watchlist (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                url TEXT NOT NULL UNIQUE,
                total_checks INTEGER NOT NULL DEFAULT 0,
                ok_checks INTEGER NOT NULL DEFAULT 0,
                last_status_code INTEGER,
                last_ok INTEGER NOT NULL DEFAULT 1,
                last_latency_ms REAL,
                last_checked_at TEXT,
                ssl_valid INTEGER,
                ssl_days_remaining INTEGER,
                ssl_issuer TEXT,
                last_error TEXT,
                history_json TEXT NOT NULL DEFAULT '[]'
            )
            """
        )

        # Insere presets iniciais apenas se a tabela estiver vazia
        async with db.execute("SELECT COUNT(*) FROM watchlist") as cur:
            row = await cur.fetchone()
            count = row[0] if row else 0
        if count == 0:
            presets = [
                ("Google", "https://google.com"),
                ("Cloudflare", "https://cloudflare.com"),
                ("GitHub", "https://github.com"),
            ]
            await db.executemany(
                "INSERT OR IGNORE INTO watchlist (name, url) VALUES (?, ?)",
                presets,
            )

        # v4.0 + v6.0: Tabela persistente de alvos do Monitor Ao Vivo (Multi-Protocolo)
        await db.execute(
            """
            CREATE TABLE IF NOT EXISTS monitor_targets (
                id TEXT PRIMARY KEY,
                target TEXT NOT NULL UNIQUE,
                label TEXT NOT NULL,
                group_name TEXT NOT NULL DEFAULT 'Core',
                interval_seconds INTEGER NOT NULL DEFAULT 1,
                protocol TEXT NOT NULL DEFAULT 'icmp',
                port INTEGER,
                paused INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL
            )
            """
        )

        # Migração segura v6.0 para bancos já existentes (adiciona protocol e port sem apagar dados)
        async with db.execute("PRAGMA table_info(monitor_targets)") as cur:
            cols = {row[1] for row in await cur.fetchall()}
        if "protocol" not in cols:
            await db.execute(
                "ALTER TABLE monitor_targets ADD COLUMN protocol TEXT NOT NULL DEFAULT 'icmp'"
            )
        if "port" not in cols:
            await db.execute("ALTER TABLE monitor_targets ADD COLUMN port INTEGER")

        # v5.0: Histórico de trocas de IP Público (WAN Tracker)
        await db.execute(
            """
            CREATE TABLE IF NOT EXISTS wan_history (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                public_ipv4 TEXT,
                public_ipv6 TEXT,
                previous_ipv4 TEXT,
                asn TEXT,
                isp TEXT,
                changed INTEGER NOT NULL DEFAULT 0,
                checked_at TEXT NOT NULL
            )
            """
        )
        await db.execute(
            "CREATE INDEX IF NOT EXISTS idx_wan_history_checked_at ON wan_history (checked_at DESC)"
        )

        # v7.0: Sentinel SOC — Eventos de Segurança & Anomalias
        await db.execute(
            """
            CREATE TABLE IF NOT EXISTS security_events (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                category TEXT NOT NULL,
                severity TEXT NOT NULL,
                title TEXT NOT NULL,
                description TEXT NOT NULL,
                source_ip TEXT,
                source_mac TEXT,
                z_score REAL,
                created_at TEXT NOT NULL,
                acknowledged INTEGER NOT NULL DEFAULT 0
            )
            """
        )
        await db.execute(
            "CREATE INDEX IF NOT EXISTS idx_security_events_created_at ON security_events (created_at DESC)"
        )

        # v7.0: Rogue Device Guard — Dispositivos Confiáveis da LAN
        await db.execute(
            """
            CREATE TABLE IF NOT EXISTS trusted_devices (
                mac TEXT PRIMARY KEY,
                nickname TEXT NOT NULL,
                ip TEXT,
                vendor TEXT,
                added_at TEXT NOT NULL
            )
            """
        )
        await db.commit()


# ---------------------------------------------------------------------------
# Diagnósticos (v1.0 + v2.0)
# ---------------------------------------------------------------------------

async def save_diagnostic(
    target: str,
    health_status: str,
    summary: str,
    payload: dict[str, Any],
    created_at: Optional[str] = None,
) -> int:
    timestamp = created_at or datetime.now(timezone.utc).astimezone().isoformat()
    payload_json = json.dumps(payload, ensure_ascii=False)
    async with aiosqlite.connect(DB_PATH) as db:
        cursor = await db.execute(
            """
            INSERT INTO diagnostics (target, created_at, health_status, summary, payload)
            VALUES (?, ?, ?, ?, ?)
            """,
            (target, timestamp, health_status, summary, payload_json),
        )
        await db.commit()
        return int(cursor.lastrowid)


async def list_diagnostics(
    search: Optional[str] = None,
    date_filter: Optional[str] = None,
    limit: int = 100,
) -> list[dict[str, Any]]:
    query = "SELECT id, target, created_at, health_status, summary FROM diagnostics WHERE 1=1"
    params: list[Any] = []

    if search and search.strip():
        query += " AND (LOWER(target) LIKE ? OR LOWER(summary) LIKE ?)"
        term = f"%{search.strip().lower()}%"
        params.extend([term, term])

    if date_filter and date_filter.strip():
        query += " AND created_at LIKE ?"
        params.append(f"{date_filter.strip()}%")

    query += " ORDER BY id DESC LIMIT ?"
    params.append(limit)

    async with aiosqlite.connect(DB_PATH) as db:
        db.row_factory = aiosqlite.Row
        async with db.execute(query, params) as cursor:
            rows = await cursor.fetchall()
            return [dict(row) for row in rows]


async def get_diagnostic(item_id: int) -> Optional[dict[str, Any]]:
    async with aiosqlite.connect(DB_PATH) as db:
        db.row_factory = aiosqlite.Row
        async with db.execute(
            "SELECT id, target, created_at, health_status, summary, payload FROM diagnostics WHERE id = ?",
            (item_id,),
        ) as cursor:
            row = await cursor.fetchone()
            if not row:
                return None
            data = dict(row)
            try:
                data["payload"] = json.loads(data["payload"])
            except json.JSONDecodeError:
                data["payload"] = {}
            return data


async def delete_diagnostic(item_id: int) -> bool:
    async with aiosqlite.connect(DB_PATH) as db:
        cursor = await db.execute("DELETE FROM diagnostics WHERE id = ?", (item_id,))
        await db.commit()
        return cursor.rowcount > 0


# ---------------------------------------------------------------------------
# Regras de Alerta (v2.0)
# ---------------------------------------------------------------------------

async def get_alert_rules() -> dict[str, Any]:
    async with aiosqlite.connect(DB_PATH) as db:
        db.row_factory = aiosqlite.Row
        async with db.execute(
            "SELECT latency_threshold_ms, packet_loss_threshold_pct, offline_consecutive_failures FROM alert_rules WHERE id = 1"
        ) as cursor:
            row = await cursor.fetchone()
            if row:
                return dict(row)
            return dict(DEFAULT_ALERT_RULES)


async def update_alert_rules(
    latency_threshold_ms: float,
    packet_loss_threshold_pct: float,
    offline_consecutive_failures: int,
) -> dict[str, Any]:
    now_iso = datetime.now(timezone.utc).astimezone().isoformat()
    async with aiosqlite.connect(DB_PATH) as db:
        await db.execute(
            """
            INSERT INTO alert_rules (id, latency_threshold_ms, packet_loss_threshold_pct, offline_consecutive_failures, updated_at)
            VALUES (1, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
                latency_threshold_ms = excluded.latency_threshold_ms,
                packet_loss_threshold_pct = excluded.packet_loss_threshold_pct,
                offline_consecutive_failures = excluded.offline_consecutive_failures,
                updated_at = excluded.updated_at
            """,
            (latency_threshold_ms, packet_loss_threshold_pct, offline_consecutive_failures, now_iso),
        )
        await db.commit()
    return {
        "latency_threshold_ms": latency_threshold_ms,
        "packet_loss_threshold_pct": packet_loss_threshold_pct,
        "offline_consecutive_failures": offline_consecutive_failures,
    }


# ---------------------------------------------------------------------------
# Incidentes (v2.0)
# ---------------------------------------------------------------------------

async def create_incident(
    target_id: str,
    target: str,
    label: str,
    event_type: str,
    severity: str,
    message: str,
    started_at: Optional[str] = None,
    resolved_at: Optional[str] = None,
    duration_seconds: Optional[float] = None,
) -> dict[str, Any]:
    ts = started_at or datetime.now(timezone.utc).astimezone().isoformat()
    async with aiosqlite.connect(DB_PATH) as db:
        cursor = await db.execute(
            """
            INSERT INTO incidents (
                target_id, target, label, event_type, severity, message, started_at, resolved_at, duration_seconds, acknowledged
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
            """,
            (target_id, target, label, event_type, severity, message, ts, resolved_at, duration_seconds),
        )
        await db.commit()
        incident_id = int(cursor.lastrowid)
    return {
        "id": incident_id,
        "target_id": target_id,
        "target": target,
        "label": label,
        "event_type": event_type,
        "severity": severity,
        "message": message,
        "started_at": ts,
        "resolved_at": resolved_at,
        "duration_seconds": duration_seconds,
        "acknowledged": False,
    }


async def list_incidents(limit: int = 100) -> list[dict[str, Any]]:
    async with aiosqlite.connect(DB_PATH) as db:
        db.row_factory = aiosqlite.Row
        async with db.execute(
            """
            SELECT id, target_id, target, label, event_type, severity, message,
                   started_at, resolved_at, duration_seconds, acknowledged
            FROM incidents
            ORDER BY id DESC
            LIMIT ?
            """,
            (limit,),
        ) as cursor:
            rows = await cursor.fetchall()
            result = []
            for row in rows:
                item = dict(row)
                item["acknowledged"] = bool(item["acknowledged"])
                result.append(item)
            return result


async def acknowledge_all_incidents() -> None:
    async with aiosqlite.connect(DB_PATH) as db:
        await db.execute("UPDATE incidents SET acknowledged = 1 WHERE acknowledged = 0")
        await db.commit()


async def clear_incidents() -> None:
    async with aiosqlite.connect(DB_PATH) as db:
        await db.execute("DELETE FROM incidents")
        await db.commit()


# ---------------------------------------------------------------------------
# Watchlist de Serviços, Uptime & SSL (v3.0)
# ---------------------------------------------------------------------------

def _row_to_watchlist(row: aiosqlite.Row) -> dict[str, Any]:
    item = dict(row)
    total = item.get("total_checks") or 0
    ok_c = item.get("ok_checks") or 0
    item["uptime_pct"] = round((ok_c / total) * 100.0, 2) if total > 0 else 100.0
    item["last_ok"] = bool(item.get("last_ok"))
    item["ssl_valid"] = None if item.get("ssl_valid") is None else bool(item["ssl_valid"])
    try:
        item["history"] = json.loads(item.pop("history_json", "[]"))
    except json.JSONDecodeError:
        item["history"] = []
    return item


async def list_watchlist() -> list[dict[str, Any]]:
    async with aiosqlite.connect(DB_PATH) as db:
        db.row_factory = aiosqlite.Row
        async with db.execute("SELECT * FROM watchlist ORDER BY id ASC") as cursor:
            rows = await cursor.fetchall()
            return [_row_to_watchlist(r) for r in rows]


async def add_watchlist_item(name: str, url: str) -> dict[str, Any]:
    async with aiosqlite.connect(DB_PATH) as db:
        cursor = await db.execute(
            "INSERT INTO watchlist (name, url) VALUES (?, ?)",
            (name.strip(), url.strip()),
        )
        await db.commit()
        wid = int(cursor.lastrowid)
        db.row_factory = aiosqlite.Row
        async with db.execute("SELECT * FROM watchlist WHERE id = ?", (wid,)) as cur:
            row = await cur.fetchone()
            return _row_to_watchlist(row)  # type: ignore[arg-type]


async def delete_watchlist_item(item_id: int) -> bool:
    async with aiosqlite.connect(DB_PATH) as db:
        cursor = await db.execute("DELETE FROM watchlist WHERE id = ?", (item_id,))
        await db.commit()
        return cursor.rowcount > 0


async def update_watchlist_check(
    item_id: int,
    ok: bool,
    status_code: Optional[int],
    latency_ms: Optional[float],
    ssl_valid: Optional[bool],
    ssl_days_remaining: Optional[int],
    ssl_issuer: Optional[str],
    last_error: Optional[str],
) -> Optional[dict[str, Any]]:
    now_iso = datetime.now(timezone.utc).astimezone().isoformat()
    async with aiosqlite.connect(DB_PATH) as db:
        db.row_factory = aiosqlite.Row
        async with db.execute("SELECT * FROM watchlist WHERE id = ?", (item_id,)) as cur:
            row = await cur.fetchone()
            if not row:
                return None
            current = dict(row)

        total = (current.get("total_checks") or 0) + 1
        ok_c = (current.get("ok_checks") or 0) + (1 if ok else 0)
        try:
            history = json.loads(current.get("history_json") or "[]")
        except json.JSONDecodeError:
            history = []

        history.append(
            {
                "timestamp": now_iso,
                "ok": ok,
                "latency_ms": latency_ms,
                "status_code": status_code,
            }
        )
        history = history[-30:]  # últimos 30 checks para barras estilo Statuspage

        await db.execute(
            """
            UPDATE watchlist
            SET total_checks = ?, ok_checks = ?, last_status_code = ?, last_ok = ?,
                last_latency_ms = ?, last_checked_at = ?, ssl_valid = ?,
                ssl_days_remaining = ?, ssl_issuer = ?, last_error = ?, history_json = ?
            WHERE id = ?
            """,
            (
                total,
                ok_c,
                status_code,
                1 if ok else 0,
                latency_ms,
                now_iso,
                None if ssl_valid is None else (1 if ssl_valid else 0),
                ssl_days_remaining,
                ssl_issuer,
                last_error,
                json.dumps(history, ensure_ascii=False),
                item_id,
            ),
        )
        await db.commit()
        async with db.execute("SELECT * FROM watchlist WHERE id = ?", (item_id,)) as cur:
            updated = await cur.fetchone()
            return _row_to_watchlist(updated) if updated else None


# ---------------------------------------------------------------------------
# Alvos Persistentes do Monitor Ao Vivo (v4.0)
# ---------------------------------------------------------------------------

async def list_monitor_targets_db() -> list[dict[str, Any]]:
    async with aiosqlite.connect(DB_PATH) as db:
        db.row_factory = aiosqlite.Row
        async with db.execute(
            "SELECT id, target, label, group_name, interval_seconds, protocol, port, paused, created_at FROM monitor_targets ORDER BY rowid ASC"
        ) as cursor:
            rows = await cursor.fetchall()
            out = []
            for r in rows:
                d = dict(r)
                d["paused"] = bool(d["paused"])
                d["protocol"] = d.get("protocol") or "icmp"
                out.append(d)
            return out


async def upsert_monitor_target_db(
    target_id: str,
    target: str,
    label: str,
    group_name: str = "Core",
    interval_seconds: int = 1,
    paused: bool = False,
    protocol: str = "icmp",
    port: Optional[int] = None,
) -> None:
    now_iso = datetime.now(timezone.utc).astimezone().isoformat()
    async with aiosqlite.connect(DB_PATH) as db:
        await db.execute(
            """
            INSERT INTO monitor_targets (id, target, label, group_name, interval_seconds, protocol, port, paused, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(target) DO UPDATE SET
                label = excluded.label,
                group_name = excluded.group_name,
                interval_seconds = excluded.interval_seconds,
                protocol = excluded.protocol,
                port = excluded.port,
                paused = excluded.paused
            """,
            (
                target_id,
                target,
                label,
                group_name,
                interval_seconds,
                protocol,
                port,
                1 if paused else 0,
                now_iso,
            ),
        )
        await db.commit()


async def update_monitor_target_paused_db(target_id: str, paused: bool) -> None:
    async with aiosqlite.connect(DB_PATH) as db:
        await db.execute(
            "UPDATE monitor_targets SET paused = ? WHERE id = ?",
            (1 if paused else 0, target_id),
        )
        await db.commit()


async def delete_monitor_target_db(target_id: str) -> None:
    async with aiosqlite.connect(DB_PATH) as db:
        await db.execute("DELETE FROM monitor_targets WHERE id = ?", (target_id,))
        await db.commit()


async def clear_monitor_targets_db() -> None:
    async with aiosqlite.connect(DB_PATH) as db:
        await db.execute("DELETE FROM monitor_targets")
        await db.commit()


# ---------------------------------------------------------------------------
# Histórico de IP Público / WAN Tracker (v5.0)
# ---------------------------------------------------------------------------

async def get_latest_wan_record() -> Optional[dict[str, Any]]:
    async with aiosqlite.connect(DB_PATH) as db:
        db.row_factory = aiosqlite.Row
        async with db.execute(
            "SELECT * FROM wan_history ORDER BY id DESC LIMIT 1"
        ) as cur:
            row = await cur.fetchone()
            if not row:
                return None
            d = dict(row)
            d["changed"] = bool(d["changed"])
            return d


async def record_wan_event(
    public_ipv4: Optional[str],
    public_ipv6: Optional[str],
    previous_ipv4: Optional[str],
    asn: Optional[str],
    isp: Optional[str],
    changed: bool,
) -> dict[str, Any]:
    now_iso = datetime.now(timezone.utc).astimezone().isoformat()
    async with aiosqlite.connect(DB_PATH) as db:
        cursor = await db.execute(
            """
            INSERT INTO wan_history (public_ipv4, public_ipv6, previous_ipv4, asn, isp, changed, checked_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (public_ipv4, public_ipv6, previous_ipv4, asn, isp, 1 if changed else 0, now_iso),
        )
        await db.commit()
        wid = int(cursor.lastrowid)
    return {
        "id": wid,
        "public_ipv4": public_ipv4,
        "public_ipv6": public_ipv6,
        "previous_ipv4": previous_ipv4,
        "asn": asn,
        "isp": isp,
        "changed": changed,
        "checked_at": now_iso,
    }


async def list_wan_history(limit: int = 50) -> list[dict[str, Any]]:
    async with aiosqlite.connect(DB_PATH) as db:
        db.row_factory = aiosqlite.Row
        async with db.execute(
            "SELECT * FROM wan_history ORDER BY id DESC LIMIT ?",
            (limit,),
        ) as cur:
            rows = await cur.fetchall()
            out = []
            for r in rows:
                d = dict(r)
                d["changed"] = bool(d["changed"])
                out.append(d)
            return out


# ---------------------------------------------------------------------------
# Sentinel SOC — Security Events & Trusted Devices (v7.0)
# ---------------------------------------------------------------------------

async def create_security_event(
    category: str,
    severity: str,
    title: str,
    description: str,
    source_ip: Optional[str] = None,
    source_mac: Optional[str] = None,
    z_score: Optional[float] = None,
) -> dict[str, Any]:
    now_iso = datetime.now(timezone.utc).astimezone().isoformat()
    async with aiosqlite.connect(DB_PATH) as db:
        cursor = await db.execute(
            """
            INSERT INTO security_events (
                category, severity, title, description, source_ip, source_mac, z_score, created_at, acknowledged
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)
            """,
            (category, severity, title, description, source_ip, source_mac, z_score, now_iso),
        )
        await db.commit()
        eid = int(cursor.lastrowid)
    return {
        "id": eid,
        "category": category,
        "severity": severity,
        "title": title,
        "description": description,
        "source_ip": source_ip,
        "source_mac": source_mac,
        "z_score": z_score,
        "created_at": now_iso,
        "acknowledged": False,
    }


async def list_security_events(
    severity: Optional[str] = None,
    limit: int = 100,
) -> list[dict[str, Any]]:
    query = "SELECT * FROM security_events WHERE 1=1"
    params: list[Any] = []
    if severity and severity.lower() != "all":
        query += " AND LOWER(severity) = ?"
        params.append(severity.lower())
    query += " ORDER BY id DESC LIMIT ?"
    params.append(limit)
    async with aiosqlite.connect(DB_PATH) as db:
        db.row_factory = aiosqlite.Row
        async with db.execute(query, params) as cur:
            rows = await cur.fetchall()
            out = []
            for r in rows:
                d = dict(r)
                d["acknowledged"] = bool(d["acknowledged"])
                out.append(d)
            return out


async def clear_security_events() -> None:
    async with aiosqlite.connect(DB_PATH) as db:
        await db.execute("DELETE FROM security_events")
        await db.commit()


async def list_trusted_devices() -> list[dict[str, Any]]:
    async with aiosqlite.connect(DB_PATH) as db:
        db.row_factory = aiosqlite.Row
        async with db.execute("SELECT * FROM trusted_devices ORDER BY added_at DESC") as cur:
            return [dict(r) for r in await cur.fetchall()]


async def upsert_trusted_device(
    mac: str,
    nickname: str,
    ip: Optional[str] = None,
    vendor: Optional[str] = None,
) -> dict[str, Any]:
    now_iso = datetime.now(timezone.utc).astimezone().isoformat()
    async with aiosqlite.connect(DB_PATH) as db:
        await db.execute(
            """
            INSERT INTO trusted_devices (mac, nickname, ip, vendor, added_at)
            VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(mac) DO UPDATE SET
                nickname = excluded.nickname,
                ip = COALESCE(excluded.ip, trusted_devices.ip),
                vendor = COALESCE(excluded.vendor, trusted_devices.vendor)
            """,
            (mac, nickname.strip() or mac, ip, vendor, now_iso),
        )
        await db.commit()
    return {"mac": mac, "nickname": nickname, "ip": ip, "vendor": vendor, "added_at": now_iso}


async def delete_trusted_device(mac: str) -> bool:
    async with aiosqlite.connect(DB_PATH) as db:
        cursor = await db.execute("DELETE FROM trusted_devices WHERE mac = ?", (mac,))
        await db.commit()
        return cursor.rowcount > 0
