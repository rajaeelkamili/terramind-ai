"""Shared connector infrastructure: documented metadata, polite HTTP with retries and rate limiting."""

from __future__ import annotations

import logging
import os
import threading
import time
from dataclasses import asdict, dataclass, field
from typing import Any

import httpx

log = logging.getLogger("terramind.connectors")

USER_AGENT = "TerraMindAI/0.1 (research prototype; environmental risk intelligence)"


class ConnectorError(RuntimeError):
    """Raised when a source cannot deliver valid data. Message is safe to show to users."""


class CredentialsRequired(ConnectorError):
    pass


@dataclass(frozen=True)
class ConnectorInfo:
    key: str
    name: str
    provider: str
    homepage: str
    description: str
    license: str
    auth: str  # "none" | env var names required
    spatial_resolution: str
    temporal_coverage: str
    geographic_coverage: str
    modalities: tuple[str, ...] = field(default_factory=tuple)
    rate_limit_per_sec: float = 2.0

    def to_dict(self) -> dict[str, Any]:
        d = asdict(self)
        d["modalities"] = list(self.modalities)
        d["credentials_configured"] = self.credentials_configured()
        return d

    def credentials_configured(self) -> bool:
        if self.auth == "none":
            return True
        return all(os.environ.get(v) for v in self.auth.split(","))


class RateLimiter:
    def __init__(self, per_sec: float) -> None:
        self.min_interval = 1.0 / per_sec if per_sec > 0 else 0.0
        self._last = 0.0
        self._lock = threading.Lock()

    def wait(self) -> None:
        with self._lock:
            delta = time.monotonic() - self._last
            if delta < self.min_interval:
                time.sleep(self.min_interval - delta)
            self._last = time.monotonic()


class BaseConnector:
    info: ConnectorInfo
    max_retries = 4
    timeout = 60.0

    def __init__(self, client: httpx.Client | None = None) -> None:
        self._client = client or httpx.Client(
            timeout=self.timeout, headers={"User-Agent": USER_AGENT}, follow_redirects=True
        )
        self._limiter = RateLimiter(self.info.rate_limit_per_sec)

    def require_credentials(self) -> None:
        if not self.info.credentials_configured():
            raise CredentialsRequired(
                f"{self.info.name} requires credentials ({self.info.auth}). See docs/datasets/README.md."
            )

    def get(self, url: str, **kwargs: Any) -> httpx.Response:
        """GET with rate limiting, exponential backoff on 429/5xx/network errors."""
        last_exc: Exception | None = None
        for attempt in range(self.max_retries):
            self._limiter.wait()
            try:
                resp = self._client.get(url, **kwargs)
            except httpx.HTTPError as exc:  # network level
                last_exc = exc
                log.warning("%s network error (attempt %d): %s", self.info.key, attempt + 1, exc)
            else:
                if resp.status_code == 429 or resp.status_code >= 500:
                    retry_after = float(resp.headers.get("Retry-After", 2 ** attempt))
                    log.warning("%s HTTP %s, retrying in %.1fs", self.info.key, resp.status_code, retry_after)
                    time.sleep(min(retry_after, 30))
                    last_exc = ConnectorError(f"HTTP {resp.status_code}")
                    continue
                if resp.status_code >= 400:
                    raise ConnectorError(f"{self.info.name} returned HTTP {resp.status_code} for {url}")
                return resp
            time.sleep(min(2 ** attempt, 20))
        raise ConnectorError(f"{self.info.name} unavailable after {self.max_retries} attempts: {last_exc}")

    def get_json(self, url: str, **kwargs: Any) -> Any:
        resp = self.get(url, **kwargs)
        try:
            return resp.json()
        except ValueError as exc:
            raise ConnectorError(f"{self.info.name} returned invalid JSON") from exc

    def close(self) -> None:
        self._client.close()

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.close()
