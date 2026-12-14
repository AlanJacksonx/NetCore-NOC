from __future__ import annotations

import time
from typing import Any, Optional


class TTLCache:
    """Cache leve em memória com expiração por TTL para WHOIS, OUI e Reverse DNS."""

    def __init__(self, default_ttl: float = 300.0, max_items: int = 1024) -> None:
        self._ttl = default_ttl
        self._max_items = max_items
        self._store: dict[str, tuple[float, Any]] = {}

    def get(self, key: str) -> Optional[Any]:
        entry = self._store.get(key)
        if not entry:
            return None
        expires_at, value = entry
        if time.monotonic() > expires_at:
            self._store.pop(key, None)
            return None
        return value

    def set(self, key: str, value: Any, ttl: Optional[float] = None) -> None:
        if len(self._store) >= self._max_items:
            now = time.monotonic()
            expired = [k for k, (exp, _) in self._store.items() if now > exp]
            for k in expired:
                self._store.pop(k, None)
            if len(self._store) >= self._max_items:
                # Remove o mais antigo
                first_key = next(iter(self._store))
                self._store.pop(first_key, None)
        self._store[key] = (time.monotonic() + (ttl if ttl is not None else self._ttl), value)


whois_cache = TTLCache(default_ttl=600.0, max_items=512)
rdns_cache = TTLCache(default_ttl=300.0, max_items=1024)
oui_cache = TTLCache(default_ttl=3600.0, max_items=2048)
