"""Request-id, access logging, Prometheus metrics, rate limiting and security headers."""

from __future__ import annotations

import logging
import time
import uuid
from collections import defaultdict, deque

from prometheus_client import Counter, Histogram
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request
from starlette.responses import JSONResponse

from .logging import request_id_var

log = logging.getLogger("terramind.access")

REQUESTS = Counter("terramind_http_requests_total", "HTTP requests", ["method", "route", "status"])
LATENCY = Histogram(
    "terramind_http_request_duration_seconds",
    "HTTP latency",
    ["method", "route"],
    buckets=(0.01, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10),
)
RATE_LIMITED = Counter("terramind_rate_limited_total", "Requests rejected by the rate limiter")


class ObservabilityMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next):
        rid = request.headers.get("X-Request-ID") or uuid.uuid4().hex[:16]
        token = request_id_var.set(rid)
        start = time.perf_counter()
        status = 500
        try:
            response = await call_next(request)
            status = response.status_code
            response.headers["X-Request-ID"] = rid
            response.headers["X-Content-Type-Options"] = "nosniff"
            response.headers["X-Frame-Options"] = "DENY"
            response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
            return response
        finally:
            dur = time.perf_counter() - start
            route = request.scope.get("route")
            path_tpl = getattr(route, "path", "unmatched")
            REQUESTS.labels(request.method, path_tpl, str(status)).inc()
            LATENCY.labels(request.method, path_tpl).observe(dur)
            if not request.url.path.startswith(("/metrics", "/api/v1/health")):
                log.info(
                    "request",
                    extra={
                        "method": request.method,
                        "path": request.url.path,
                        "status": status,
                        "duration_ms": round(dur * 1000, 1),
                    },
                )
            request_id_var.reset(token)


class RateLimitMiddleware(BaseHTTPMiddleware):
    """Per-client-IP limit per minute. Uses Redis (fixed 60 s window, shared by all replicas) when
    ``redis_url`` is configured and reachable; otherwise an in-memory sliding window (single process)."""

    def __init__(self, app, per_minute: int = 240, redis_url: str | None = None):
        super().__init__(app)
        self.per_minute = per_minute
        self.hits: dict[str, deque] = defaultdict(deque)
        self.redis = None
        if redis_url:
            try:
                import redis

                self.redis = redis.Redis.from_url(redis_url, socket_timeout=0.2, socket_connect_timeout=0.2)
                self.redis.ping()
            except Exception as exc:  # degrade gracefully, never block requests on Redis
                log.warning(
                    "redis rate limiter unavailable (%s); using in-memory limiter", type(exc).__name__
                )
                self.redis = None

    def _over_limit(self, ip: str) -> bool:
        if self.redis is not None:
            try:
                key = f"tm:rl:{ip}:{int(time.time() // 60)}"
                n = self.redis.incr(key)
                if n == 1:
                    self.redis.expire(key, 70)
                return n > self.per_minute
            except Exception as exc:  # fall through to the local limiter
                log.debug("redis rate limit check failed: %s", type(exc).__name__)
        now = time.monotonic()
        q = self.hits[ip]
        while q and now - q[0] > 60:
            q.popleft()
        if len(q) >= self.per_minute:
            return True
        q.append(now)
        return False

    async def dispatch(self, request: Request, call_next):
        if self.per_minute <= 0 or request.url.path.startswith(("/metrics", "/api/v1/health")):
            return await call_next(request)
        ip = request.client.host if request.client else "unknown"
        if self._over_limit(ip):
            RATE_LIMITED.inc()
            return JSONResponse(
                {"error": {"code": "rate_limited", "message": "Too many requests, slow down."}},
                status_code=429,
                headers={"Retry-After": "30"},
            )
        return await call_next(request)
