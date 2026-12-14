from __future__ import annotations

import asyncio
import time
from typing import Optional
from urllib.parse import urlparse

import httpx

from app.database import list_watchlist, update_watchlist_check
from app.services.diagnostics import _inspect_ssl_sync


async def check_single_watchlist_item(item: dict) -> Optional[dict]:
    url: str = item["url"]
    if not url.startswith(("http://", "https://")):
        url = f"https://{url}"

    parsed = urlparse(url)
    hostname = parsed.hostname or ""
    is_https = parsed.scheme == "https"

    ssl_task = (
        asyncio.to_thread(_inspect_ssl_sync, hostname, parsed.port or 443, 5.0)
        if (is_https and hostname)
        else None
    )

    status_code: Optional[int] = None
    latency_ms: Optional[float] = None
    ok = False
    last_error: Optional[str] = None

    started = time.perf_counter()
    try:
        async with httpx.AsyncClient(
            timeout=httpx.Timeout(6.0),
            follow_redirects=True,
            verify=False,
            headers={"User-Agent": "NetCore-NOC-Watchlist/3.0"},
        ) as client:
            resp = await client.get(url)
            latency_ms = round((time.perf_counter() - started) * 1000.0, 2)
            status_code = resp.status_code
            ok = 200 <= resp.status_code < 400
            if not ok:
                last_error = f"HTTP {resp.status_code}"
    except Exception as exc:
        latency_ms = round((time.perf_counter() - started) * 1000.0, 2)
        last_error = str(exc)

    ssl_valid: Optional[bool] = None
    ssl_days: Optional[int] = None
    ssl_issuer: Optional[str] = None
    if ssl_task:
        try:
            ssl_info = await ssl_task
            ssl_valid = ssl_info.valid
            ssl_days = ssl_info.days_remaining
            ssl_issuer = ssl_info.issuer
        except Exception:
            ssl_valid = False

    return await update_watchlist_check(
        item_id=item["id"],
        ok=ok,
        status_code=status_code,
        latency_ms=latency_ms,
        ssl_valid=ssl_valid,
        ssl_days_remaining=ssl_days,
        ssl_issuer=ssl_issuer,
        last_error=last_error,
    )


async def check_all_watchlist() -> list[dict]:
    items = await list_watchlist()
    if not items:
        return []
    await asyncio.gather(*(check_single_watchlist_item(i) for i in items), return_exceptions=True)
    return await list_watchlist()


class WatchlistScheduler:
    def __init__(self, interval_seconds: int = 60) -> None:
        self._interval = interval_seconds
        self._task: Optional[asyncio.Task[None]] = None
        self._running = False

    async def start(self) -> None:
        if self._running:
            return
        self._running = True
        self._task = asyncio.create_task(self._loop(), name="netcore-watchlist-loop")

    async def stop(self) -> None:
        self._running = False
        if self._task:
            self._task.cancel()
            try:
                await self._task
            except asyncio.CancelledError:
                pass
            self._task = None

    async def _loop(self) -> None:
        # Primeira verificação leve logo após iniciar
        await asyncio.sleep(3.0)
        while self._running:
            try:
                await check_all_watchlist()
            except Exception:
                pass
            await asyncio.sleep(self._interval)


watchlist_scheduler = WatchlistScheduler(interval_seconds=60)
