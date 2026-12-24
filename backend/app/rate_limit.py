"""
In-memory bounded per-client-IP sliding-window rate limiter for POST/DELETE routes.
"""
import os
import threading
import time
from collections import OrderedDict, deque
from typing import Deque
from fastapi import HTTPException, Request, status

_WINDOW_SECONDS = 60.0
_MAX_TRACKED_KEYS = 1000

_lock = threading.Lock()
_buckets: "OrderedDict[str, Deque[float]]" = OrderedDict()


def reset_rate_limits() -> None:
    """Clear all rate-limit buckets (used by test fixtures)."""
    with _lock:
        _buckets.clear()


def _client_ip(request: Request) -> str:
    # Prefer X-Real-IP set by nginx reverse proxy; fall back to peer host
    real_ip = request.headers.get("x-real-ip")
    if real_ip and real_ip.strip():
        return real_ip.strip()[:64]
    if request.client and request.client.host:
        return request.client.host[:64]
    return "unknown"


def _get_limit(env_var: str, default: int) -> int:
    raw = os.getenv(env_var, "").strip()
    if raw.isdigit():
        val = int(raw)
        if val > 0:
            return val
    return default


def _check_bucket(key: str, limit: int) -> None:
    now = time.monotonic()
    cutoff = now - _WINDOW_SECONDS

    with _lock:
        bucket = _buckets.get(key)
        if bucket is None:
            bucket = deque()
            _buckets[key] = bucket
        else:
            _buckets.move_to_end(key)

        while bucket and bucket[0] <= cutoff:
            bucket.popleft()

        if len(bucket) >= limit:
            retry_after = max(1, int(_WINDOW_SECONDS - (now - bucket[0])) + 1)
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Rate limit exceeded. Please retry later.",
                headers={"Retry-After": str(retry_after)},
            )

        bucket.append(now)

        # Bound memory across unique client IPs/routes
        while len(_buckets) > _MAX_TRACKED_KEYS:
            _buckets.popitem(last=False)


def rate_limit_post(request: Request) -> None:
    """Rate limit dependency for standard POST endpoints."""
    limit = _get_limit("RATE_LIMIT_POST_PER_MIN", 60)
    key = f"post:{request.url.path}:{_client_ip(request)}"
    _check_bucket(key, limit)


def rate_limit_sensitive(request: Request) -> None:
    """Tighter rate limit dependency for DELETE/matrix/live-LLM endpoints."""
    limit = _get_limit("RATE_LIMIT_SENSITIVE_PER_MIN", 15)
    key = f"sensitive:{request.url.path}:{_client_ip(request)}"
    _check_bucket(key, limit)
