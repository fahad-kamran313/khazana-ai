"""Small in-memory per-client rate limiter for the expensive endpoints.

Good enough for a single-process deployment. Swap for Redis if the API is scaled out.
"""

from __future__ import annotations

import threading
import time
from collections import defaultdict, deque

from fastapi import Request
from fastapi.responses import JSONResponse


class SlidingWindowLimiter:
    def __init__(self, limits_per_minute: dict[str, int]):
        # path prefix -> max requests per 60 s window
        self._limits = {path: max(1, n) for path, n in limits_per_minute.items()}
        self._hits: dict[tuple[str, str], deque[float]] = defaultdict(deque)
        self._lock = threading.Lock()

    def reset(self) -> None:
        with self._lock:
            self._hits.clear()

    def _limit_for(self, path: str) -> tuple[str, int] | None:
        for prefix, limit in self._limits.items():
            if path == prefix or path.startswith(prefix + "/"):
                return prefix, limit
        return None

    def check(self, client_key: str, path: str) -> int | None:
        """Return seconds to wait when over the limit, else ``None``."""
        match = self._limit_for(path)
        if match is None:
            return None
        prefix, limit = match
        now = time.monotonic()
        with self._lock:
            window = self._hits[(client_key, prefix)]
            while window and now - window[0] > 60.0:
                window.popleft()
            if len(window) >= limit:
                return int(60.0 - (now - window[0])) + 1
            window.append(now)
        return None


def client_key_for(request: Request) -> str:
    # Cloud Run appends the real client address as the last entry. Earlier entries are sent by
    # the client and could be forged to dodge the limit.
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        return forwarded.split(",")[-1].strip()
    return request.client.host if request.client else "unknown"


async def rate_limit_middleware(request: Request, call_next, limiter: SlidingWindowLimiter):
    if request.method == "POST":
        wait = limiter.check(client_key_for(request), request.url.path)
        if wait is not None:
            return JSONResponse(
                status_code=429,
                headers={"Retry-After": str(wait)},
                content={
                    "error": f"Too many requests. Try again in {wait} seconds.",
                    "code": "RATE_LIMITED",
                },
            )
    return await call_next(request)
