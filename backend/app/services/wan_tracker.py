from __future__ import annotations

import asyncio
import ipaddress
from typing import Optional

import httpx

from app.database import get_latest_wan_record, list_wan_history, record_wan_event


async def _fetch_text_ip(url: str) -> Optional[str]:
    try:
        async with httpx.AsyncClient(timeout=4.0) as client:
            resp = await client.get(url)
            if resp.status_code == 200:
                val = resp.text.strip()
                ipaddress.ip_address(val)
                return val
    except Exception:
        return None
    return None


async def _fetch_isp_asn(ip: str) -> tuple[Optional[str], Optional[str]]:
    try:
        async with httpx.AsyncClient(timeout=4.5) as client:
            resp = await client.get(
                f"http://ip-api.com/json/{ip}?fields=status,isp,org,as,asname"
            )
            if resp.status_code == 200:
                data = resp.json()
                if data.get("status") == "success":
                    as_raw = data.get("as") or ""
                    asn = as_raw.split(" ")[0] if as_raw else None
                    isp = data.get("isp") or data.get("org")
                    return asn, isp
    except Exception:
        pass
    return None, None


async def check_wan_now() -> dict:
    """
    Checa IP público IPv4/IPv6 + ASN/ISP.
    Registra automaticamente em `wan_history` se for o primeiro registro ou se o IP público mudou.
    """
    pub_v4, pub_v6 = await asyncio.gather(
        _fetch_text_ip("https://api.ipify.org"),
        _fetch_text_ip("https://api6.ipify.org"),
    )

    if not pub_v4 and not pub_v6:
        latest = await get_latest_wan_record()
        history = await list_wan_history(30)
        return {
            "current": latest,
            "changed": False,
            "history": history,
            "error": "Sem acesso externo para verificar o IP público.",
        }

    asn, isp = await _fetch_isp_asn(pub_v4) if pub_v4 else (None, None)
    latest = await get_latest_wan_record()

    changed = False
    if latest is None:
        current = await record_wan_event(
            public_ipv4=pub_v4,
            public_ipv6=pub_v6,
            previous_ipv4=None,
            asn=asn,
            isp=isp,
            changed=False,
        )
    elif (pub_v4 and latest.get("public_ipv4") != pub_v4) or (
        pub_v6 and latest.get("public_ipv6") != pub_v6
    ):
        changed = True
        current = await record_wan_event(
            public_ipv4=pub_v4,
            public_ipv6=pub_v6,
            previous_ipv4=latest.get("public_ipv4"),
            asn=asn,
            isp=isp,
            changed=True,
        )
    else:
        current = latest

    history = await list_wan_history(30)
    return {
        "current": current,
        "changed": changed,
        "history": history,
        "error": None,
    }


async def get_wan_history_payload() -> dict:
    latest = await get_latest_wan_record()
    if latest is None:
        return await check_wan_now()
    history = await list_wan_history(30)
    return {
        "current": latest,
        "changed": False,
        "history": history,
        "error": None,
    }


class WanTrackerScheduler:
    def __init__(self, interval_seconds: int = 300) -> None:
        self._interval = interval_seconds
        self._task: Optional[asyncio.Task[None]] = None
        self._running = False

    async def start(self) -> None:
        if self._running:
            return
        self._running = True
        self._task = asyncio.create_task(self._loop(), name="netcore-wan-tracker")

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
        await asyncio.sleep(4.0)
        while self._running:
            try:
                await check_wan_now()
            except Exception:
                pass
            await asyncio.sleep(self._interval)


wan_tracker_scheduler = WanTrackerScheduler(interval_seconds=300)
