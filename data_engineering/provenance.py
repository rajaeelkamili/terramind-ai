"""Provenance records and the file-based data catalog.

The catalog (``<data_dir>/catalog.json``) is the hand-off point between the data pipelines and the
backend: pipelines append :class:`DatasetRecord` entries, the backend imports them into PostgreSQL.

``origin`` is the single most important field for scientific integrity:

* ``observed``  – values measured by an instrument / published by the source as observations
* ``derived``   – deterministic transformation of observed data (e.g. NDWI, SPI, slope)
* ``model``     – output of a statistical / ML model (estimate, never an observation)
* ``synthetic`` – generated for demonstration or testing; never presented as real
"""

from __future__ import annotations

import contextlib
import hashlib
import json
import os
import threading
import time
from dataclasses import asdict, dataclass, field
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, Literal

from . import data_dir

Origin = Literal["observed", "derived", "model", "synthetic"]
_LOCK = threading.Lock()


@contextlib.contextmanager
def _file_lock(path: Path, timeout: float = 30.0):
    """Cross-process lock via exclusive lock-file creation (pipelines may run concurrently)."""
    path.parent.mkdir(parents=True, exist_ok=True)
    deadline = time.time() + timeout
    while True:
        try:
            fd = os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY)
            break
        except FileExistsError:
            if time.time() > deadline:  # stale lock from a crashed process
                path.unlink(missing_ok=True)
                continue
            time.sleep(0.05)
    try:
        yield
    finally:
        os.close(fd)
        path.unlink(missing_ok=True)


def utcnow_iso() -> str:
    return datetime.now(UTC).replace(microsecond=0).isoformat()


@dataclass
class ProcessingStep:
    name: str
    params: dict[str, Any] = field(default_factory=dict)
    at: str = field(default_factory=utcnow_iso)


@dataclass
class DatasetRecord:
    id: str
    name: str
    source: str
    source_url: str
    origin: Origin
    domain: str  # flood | fire | drought | land_degradation | shared
    format: str
    license: str
    acquired_at: str
    observation_start: str | None
    observation_end: str | None
    bbox: list[float] | None  # [minx, miny, maxx, maxy] EPSG:4326
    spatial_resolution: str
    crs: str = "EPSG:4326"
    files: list[str] = field(default_factory=list)
    parents: list[str] = field(default_factory=list)
    processing: list[ProcessingStep] = field(default_factory=list)
    quality: dict[str, Any] = field(default_factory=dict)
    status: Literal["ready", "partial", "failed", "credentials_required", "unavailable"] = "ready"
    notes: str = ""

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


def file_sha256(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


class Catalog:
    """Thread-safe JSON catalog keyed by dataset id (upsert semantics)."""

    def __init__(self, path: Path | None = None) -> None:
        self.path = path or (data_dir() / "catalog.json")

    def load(self) -> dict[str, dict[str, Any]]:
        if not self.path.exists():
            return {}
        return json.loads(self.path.read_text(encoding="utf-8"))

    def upsert(self, record: DatasetRecord) -> None:
        with _LOCK, _file_lock(self.path.with_suffix(".lock")):
            items = self.load()
            items[record.id] = record.to_dict()
            self.path.parent.mkdir(parents=True, exist_ok=True)
            tmp = self.path.with_suffix(f".{os.getpid()}.tmp")
            tmp.write_text(json.dumps(items, indent=2, ensure_ascii=False), encoding="utf-8")
            tmp.replace(self.path)

    def get(self, dataset_id: str) -> dict[str, Any] | None:
        return self.load().get(dataset_id)
