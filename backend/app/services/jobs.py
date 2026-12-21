"""Background jobs: a DB-backed queue so long geospatial/AI tasks never block API requests.

* API inserts an ``AnalysisJob`` row (status=queued) and returns immediately (HTTP 202).
* A worker claims queued jobs (``SELECT … FOR UPDATE SKIP LOCKED`` on PostgreSQL) and runs them.
  In Docker this is the dedicated ``worker`` service (``python -m app.worker``); in local dev without
  a worker, ``TM_RUN_JOBS_INLINE=true`` runs them in an in-process thread pool.
"""

from __future__ import annotations

import logging
import socket
import threading
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime

from prometheus_client import Counter, Gauge
from sqlalchemy import select

from ..core.config import get_settings
from ..database.session import SessionLocal, is_postgres
from ..models import AnalysisJob

log = logging.getLogger("terramind.jobs")

JOBS_TOTAL = Counter("terramind_jobs_total", "Jobs finished", ["kind", "status"])
JOBS_RUNNING = Gauge("terramind_jobs_running", "Jobs currently running")


def _flood_ingest(p):
    from data_engineering import data_dir
    from data_engineering.pipelines.flood_event import FLOOD_AREAS, StackBuilder

    area = FLOOD_AREAS[p.get("area", "iriqui_2024")]
    m = StackBuilder(area, data_dir() / "flood" / area.key).run(only=p.get("only"))
    return {k: v.get("status") for k, v in m["steps"].items()}


def _flood_experiment(p):
    from ai_engine.flood.experiment import run

    rep = run(p.get("area", "iriqui_2024"), n_folds=int(p.get("folds", 5)), quick=bool(p.get("quick", False)))
    return {
        "run_id": rep["run_id"],
        "runtime_s": rep["runtime_s"],
        "early_xgb": rep["fusion"]["early (XGBoost)"]["pooled_oof"],
    }


def _regional_ingest(p):
    from data_engineering.pipelines import regional

    res = {"regions": regional.ingest_regions()}
    if not p.get("skip_climate"):
        res["climate"] = regional.ingest_climate()
    res["firms"] = regional.ingest_firms()
    return res


def _firms_refresh(p):
    from data_engineering.pipelines import regional

    return regional.ingest_firms()


def _analyses(p):
    from ai_engine import analyses

    what = p.get("what", "all")
    res = {}
    for name in ("drought", "fire", "forecast", "land"):
        if what in (name, "all"):
            try:
                res[name] = getattr(analyses, name)()
            except FileNotFoundError as exc:
                res[name] = f"skipped: {exc.filename}"
    return res


def _vegetation(p):
    from data_engineering.pipelines.vegetation import run

    return run(p.get("area", "draa_zagora"))


JOB_KINDS: dict[str, tuple[Callable[[dict], dict], str]] = {
    "flood_ingest": (
        _flood_ingest,
        "Stream Sentinel-1/2, DEM, WorldCover, CHIRPS, POWER for a flood study area",
    ),
    "flood_experiment": (
        _flood_experiment,
        "Ablation + fusion experiments with spatial CV, SHAP, susceptibility map",
    ),
    "regional_ingest": (_regional_ingest, "Regions, NASA POWER climate, FIRMS detections"),
    "firms_refresh": (_firms_refresh, "Refresh FIRMS 7-day detections snapshot"),
    "regional_analyses": (_analyses, "Recompute SPI, fire weather, forecast benchmark, NDVI trends"),
    "vegetation_ingest": (_vegetation, "Annual Sentinel-2 NDVI composites for a vegetation study area"),
}

_executor: ThreadPoolExecutor | None = None
_lock = threading.Lock()


def _pool() -> ThreadPoolExecutor:
    global _executor
    with _lock:
        if _executor is None:
            _executor = ThreadPoolExecutor(
                max_workers=get_settings().job_workers, thread_name_prefix="tm-job"
            )
        return _executor


def submit(db, kind: str, params: dict, user_id: int | None) -> AnalysisJob:
    if kind not in JOB_KINDS:
        raise ValueError(f"unknown job kind '{kind}'")
    job = AnalysisJob(kind=kind, params=params, status="queued", submitted_by=user_id, progress="queued")
    db.add(job)
    db.commit()
    db.refresh(job)
    if get_settings().run_jobs_inline:
        _pool().submit(execute, job.id, "inline")
    return job


def claim_next(worker: str) -> int | None:
    with SessionLocal() as db:
        q = select(AnalysisJob).where(AnalysisJob.status == "queued").order_by(AnalysisJob.id).limit(1)
        if is_postgres():
            q = q.with_for_update(skip_locked=True)
        job = db.execute(q).scalar_one_or_none()
        if not job:
            return None
        job.status, job.worker, job.started_at, job.progress = "running", worker, datetime.now(UTC), "running"
        db.commit()
        return job.id


def execute(job_id: int, worker: str | None = None) -> None:
    from .sync import sync_all

    worker = worker or socket.gethostname()
    with SessionLocal() as db:
        job = db.get(AnalysisJob, job_id)
        if job is None:
            return
        if job.status == "queued":
            job.status, job.worker, job.started_at, job.progress = (
                "running",
                worker,
                datetime.now(UTC),
                "running",
            )
            db.commit()
        kind, params = job.kind, dict(job.params or {})
    JOBS_RUNNING.inc()
    status, result, error = "succeeded", None, None
    try:
        result = JOB_KINDS[kind][0](params)
    except Exception as exc:  # job failures are recorded, never crash the worker
        log.exception("job %s failed", job_id, extra={"job_id": job_id})
        status, error = "failed", f"{type(exc).__name__}: {str(exc)[:800]}"
    finally:
        JOBS_RUNNING.dec()
    with SessionLocal() as db:
        job = db.get(AnalysisJob, job_id)
        job.status, job.result, job.error, job.finished_at = status, result, error, datetime.now(UTC)
        job.progress = "done" if status == "succeeded" else "failed"
        db.commit()
        if status == "succeeded":
            sync_all(db)
    JOBS_TOTAL.labels(kind, status).inc()
