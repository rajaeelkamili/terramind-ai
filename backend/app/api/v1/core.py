"""Health, auth, datasets/catalog, regions, models, experiments, jobs, reports, monitoring."""

from __future__ import annotations

import json
import os
import time
import urllib.request
from datetime import UTC, datetime, timedelta
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from fastapi.responses import Response
from sqlalchemy import func, text
from sqlalchemy.orm import Session

from ...core.config import get_settings
from ...core.security import create_access_token, current_user, hash_password, require_role, verify_password
from ...database.session import get_db, is_postgres
from ...models import (
    AnalysisJob,
    AuditLog,
    Dataset,
    DataSource,
    ModelExperiment,
    ModelVersion,
    Region,
    Report,
    User,
)
from ...schemas import (
    DatasetOut,
    DataSourceOut,
    ExperimentOut,
    HealthOut,
    JobIn,
    JobOut,
    LoginIn,
    ModelVersionOut,
    ProvenanceNode,
    ProvenanceOut,
    RegionOut,
    ReportIn,
    ReportOut,
    TokenOut,
    UserCreate,
    UserOut,
)
from ...services import analytics, insights, jobs
from ...services.analytics import NotAvailable

router = APIRouter()
_STARTED = time.time()


def audit(
    db: Session, actor: str, action: str, target: str = "", details: dict | None = None, ip: str = ""
) -> None:
    db.add(AuditLog(actor=actor, action=action, target=target, details=details or {}, ip=ip))
    db.commit()


# ------------------------------------------------------------------ health
@router.get("/health/live", tags=["system"])
async def health_live() -> dict[str, str]:
    """Liveness only: the process answers. No database, no thread pool.

    Kubernetes restarts the API when this fails, so it must not depend on anything that can
    be slow for a while (the database, Redis, a busy thread pool). `/health` stays the
    readiness check: when it is slow, traffic pauses but the API is not restarted.
    """
    return {"status": "alive"}


@router.get("/health", response_model=HealthOut, tags=["system"])
def health(db: Session = Depends(get_db)):
    s = get_settings()
    checks: dict[str, Any] = {}
    try:
        db.execute(text("SELECT 1"))
        checks["database"] = {"ok": True, "dialect": "postgresql+postgis" if is_postgres() else "sqlite"}
    except Exception as exc:  # health must report, not raise
        checks["database"] = {"ok": False, "error": type(exc).__name__}
    checks["data_dir"] = {"ok": s.data_dir.exists(), "catalog": (s.data_dir / "catalog.json").exists()}
    checks["artifacts"] = {"ok": s.artifacts_dir.exists()}
    # optional services: reported when configured, never fatal (the API serves without them)
    if s.redis_url:
        try:
            import redis

            redis.Redis.from_url(s.redis_url, socket_timeout=0.3, socket_connect_timeout=0.3).ping()
            checks["redis"] = {"ok": True}
        except Exception as exc:
            checks["redis"] = {"ok": False, "error": type(exc).__name__}
    mlflow_uri = os.environ.get("MLFLOW_TRACKING_URI")
    if mlflow_uri:
        try:
            with urllib.request.urlopen(f"{mlflow_uri.rstrip('/')}/health", timeout=0.5) as r:  # noqa: S310 — operator-set URI
                checks["mlflow"] = {"ok": r.status == 200}
        except Exception as exc:
            checks["mlflow"] = {"ok": False, "error": type(exc).__name__}
    checks["uptime_s"] = round(time.time() - _STARTED)
    ok = checks["database"]["ok"]
    return HealthOut(
        status="ok" if ok else "degraded", version=s.version, env=s.env, data_mode=s.data_mode, checks=checks
    )


# ------------------------------------------------------------------ auth
@router.post("/auth/login", response_model=TokenOut, tags=["auth"])
def login(body: LoginIn, request: Request, db: Session = Depends(get_db)):
    user = db.query(User).filter(User.email == body.email.lower()).first()
    if not user or not user.is_active or not verify_password(body.password, user.password_hash):
        audit(db, body.email, "login_failed", ip=request.client.host if request.client else "")
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid email or password")
    audit(db, user.email, "login", ip=request.client.host if request.client else "")
    return TokenOut(
        access_token=create_access_token(user.email, user.role),
        expires_in=get_settings().access_token_minutes * 60,
        user=UserOut.model_validate(user),
    )


@router.get("/auth/me", response_model=UserOut, tags=["auth"])
def me(user: User = Depends(current_user)):
    return user


@router.post("/auth/users", response_model=UserOut, status_code=201, tags=["auth"])
def create_user(
    body: UserCreate, db: Session = Depends(get_db), admin: User = Depends(require_role("admin"))
):
    if db.query(User).filter(User.email == body.email.lower()).first():
        raise HTTPException(409, "A user with this email already exists")
    u = User(
        email=body.email.lower(),
        full_name=body.full_name,
        password_hash=hash_password(body.password),
        role=body.role,
    )
    db.add(u)
    db.commit()
    audit(db, admin.email, "user_created", u.email, {"role": u.role})
    return u


# ------------------------------------------------------------------ datasets
@router.get("/datasets", response_model=list[DatasetOut], tags=["datasets"])
def list_datasets(domain: str | None = None, origin: str | None = None, db: Session = Depends(get_db)):
    q = db.query(Dataset)
    if domain:
        q = q.filter(Dataset.domain == domain)
    if origin:
        q = q.filter(Dataset.origin == origin)
    return q.order_by(Dataset.domain, Dataset.id).all()


@router.get("/datasets/sources", response_model=list[DataSourceOut], tags=["datasets"])
def list_sources(db: Session = Depends(get_db)):
    return db.query(DataSource).order_by(DataSource.key).all()


@router.get("/datasets/{dataset_id}", response_model=DatasetOut, tags=["datasets"])
def get_dataset(dataset_id: str, db: Session = Depends(get_db)):
    d = db.get(Dataset, dataset_id)
    if not d:
        raise HTTPException(404, "Dataset not found")
    return d


@router.get("/datasets/{dataset_id}/provenance", response_model=ProvenanceOut, tags=["datasets"])
def provenance(dataset_id: str, db: Session = Depends(get_db)):
    """Source → dataset → model → output chain for one dataset."""
    d = db.get(Dataset, dataset_id)
    if not d:
        raise HTTPException(404, "Dataset not found")
    nodes = {
        f"src:{d.source_key or d.source}": ProvenanceNode(
            id=f"src:{d.source_key or d.source}", name=d.source, kind="source"
        )
    }
    edges = [(f"src:{d.source_key or d.source}", d.id)]
    nodes[d.id] = ProvenanceNode(id=d.id, name=d.name, kind="dataset", origin=d.origin)
    for p in d.parents:
        nodes[p] = ProvenanceNode(id=p, name=p, kind="dataset")
        edges.append((p, d.id))
    for m in db.query(ModelVersion).all():
        if (
            any(
                t.rstrip("*").rstrip(".") and d.id.startswith(t.rstrip("*").rstrip("."))
                for t in m.training_datasets
            )
            or d.id in m.training_datasets
        ):
            nodes[m.id] = ProvenanceNode(id=m.id, name=m.name, kind="model", origin="model")
            edges.append((d.id, m.id))
            out_id = f"out:{m.id}"
            nodes[out_id] = ProvenanceNode(id=out_id, name=f"{m.task[:60]}", kind="output", origin="model")
            edges.append((m.id, out_id))
    return ProvenanceOut(nodes=list(nodes.values()), edges=edges)


# ------------------------------------------------------------------ regions
@router.get("/regions", response_model=list[RegionOut], tags=["regions"])
def list_regions(db: Session = Depends(get_db)):
    return db.query(Region).order_by(Region.name).all()


@router.get("/regions/geojson", tags=["regions"])
def regions_geojson():
    """Region polygons enriched with the latest drought/fire indicators (when computed)."""
    try:
        return Response(analytics.regions_map_json(), media_type="application/json")
    except NotAvailable as exc:
        raise HTTPException(404, f"Regions not ingested yet ({exc})") from exc


@router.get("/regions/at", tags=["regions"])
def region_at(
    lon: float = Query(ge=-180, le=180), lat: float = Query(ge=-90, le=90), db: Session = Depends(get_db)
):
    """Point-in-region lookup — PostGIS ST_Contains on PostgreSQL, Shapely fallback otherwise."""
    if is_postgres():
        row = db.execute(
            text(
                "SELECT id, name FROM regions WHERE ST_Contains(geom, ST_SetSRID(ST_MakePoint(:lon, :lat), 4326)) LIMIT 1"
            ),
            {"lon": lon, "lat": lat},
        ).first()
        return {"region": dict(row._mapping) if row else None, "engine": "postgis"}
    from shapely.geometry import Point, shape

    pt = Point(lon, lat)
    for r in db.query(Region).all():
        if shape(r.geojson).contains(pt):
            return {"region": {"id": r.id, "name": r.name}, "engine": "shapely"}
    return {"region": None, "engine": "shapely"}


@router.get("/regions/{region_id}", tags=["regions"])
def region_detail(region_id: str, db: Session = Depends(get_db)):
    r = db.get(Region, region_id)
    if not r:
        raise HTTPException(404, "Region not found")
    out: dict[str, Any] = {
        "id": r.id,
        "name": r.name,
        "bbox": r.bbox,
        "centroid": [r.centroid_lon, r.centroid_lat],
        "source_dataset": r.source_dataset_id,
    }
    try:
        out["drought"] = analytics.drought()["regions"].get(region_id)
    except NotAvailable:
        out["drought"] = None
    try:
        f = analytics.fire()
        out["fire"] = (
            f["regions"].get(region_id) | {"firms_7d": f["firms"]["by_region"].get(region_id, 0)}
            if f["regions"].get(region_id)
            else None
        )
    except NotAvailable:
        out["fire"] = None
    return out


# ------------------------------------------------------------------ models & experiments
@router.get("/models", response_model=list[ModelVersionOut], tags=["models"])
def list_models(domain: str | None = None, db: Session = Depends(get_db)):
    q = db.query(ModelVersion)
    if domain:
        q = q.filter(ModelVersion.domain == domain)
    return q.order_by(ModelVersion.domain, ModelVersion.id).all()


@router.get("/experiments", response_model=list[ExperimentOut], tags=["models"])
def list_experiments(experiment: str | None = None, db: Session = Depends(get_db)):
    q = db.query(ModelExperiment)
    if experiment:
        q = q.filter(ModelExperiment.experiment == experiment)
    return q.order_by(ModelExperiment.started_at.desc()).limit(200).all()


# ------------------------------------------------------------------ jobs
@router.get("/jobs/kinds", tags=["jobs"])
def job_kinds():
    return [{"kind": k, "description": v[1]} for k, v in jobs.JOB_KINDS.items()]


@router.post("/jobs", response_model=JobOut, status_code=202, tags=["jobs"])
def create_job(body: JobIn, db: Session = Depends(get_db), user: User = Depends(require_role("analyst"))):
    try:
        job = jobs.submit(db, body.kind, body.params, user.id)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    audit(db, user.email, "job_submitted", f"job:{job.id}", {"kind": body.kind})
    return job


@router.get("/jobs", response_model=list[JobOut], tags=["jobs"])
def list_jobs(db: Session = Depends(get_db)):
    return db.query(AnalysisJob).order_by(AnalysisJob.id.desc()).limit(50).all()


@router.get("/jobs/{job_id}", response_model=JobOut, tags=["jobs"])
def get_job(job_id: int, db: Session = Depends(get_db)):
    j = db.get(AnalysisJob, job_id)
    if not j:
        raise HTTPException(404, "Job not found")
    return j


# ------------------------------------------------------------------ insights & reports
@router.get("/insights", tags=["insights"])
def get_insights():
    return insights.generate()


@router.post("/reports", response_model=ReportOut, status_code=201, tags=["reports"])
def create_report(
    body: ReportIn, db: Session = Depends(get_db), user: User = Depends(require_role("analyst"))
):
    try:
        content = insights.build_report(body.scope, body.scope_id)
    except NotAvailable as exc:
        raise HTTPException(404, f"Required analysis not available: {exc}") from exc
    rep = Report(
        title=content["title"], scope=body.scope, scope_id=body.scope_id, content=content, created_by=user.id
    )
    db.add(rep)
    db.commit()
    audit(db, user.email, "report_created", f"report:{rep.id}")
    return rep


@router.get("/reports", response_model=list[ReportOut], tags=["reports"])
def list_reports(db: Session = Depends(get_db)):
    return db.query(Report).order_by(Report.id.desc()).limit(100).all()


@router.get("/reports/{report_id}", response_model=ReportOut, tags=["reports"])
def get_report(report_id: int, db: Session = Depends(get_db)):
    r = db.get(Report, report_id)
    if not r:
        raise HTTPException(404, "Report not found")
    return r


# ------------------------------------------------------------------ monitoring (technical, not environmental)
@router.get("/monitoring/system", tags=["system"])
def system_status(db: Session = Depends(get_db)):
    from ...core.middleware import LATENCY, REQUESTS

    s = get_settings()
    counts = dict(db.query(AnalysisJob.status, func.count()).group_by(AnalysisJob.status).all())
    total, errors = 0.0, 0.0
    for m in REQUESTS.collect():
        for smp in m.samples:
            if smp.name.endswith("_total"):
                total += smp.value
                if smp.labels.get("status", "").startswith("5"):
                    errors += smp.value
    lat_sum = lat_cnt = 0.0
    for m in LATENCY.collect():
        for smp in m.samples:
            if smp.name.endswith("_sum"):
                lat_sum += smp.value
            elif smp.name.endswith("_count"):
                lat_cnt += smp.value
    cat = (
        json.loads((s.data_dir / "catalog.json").read_text(encoding="utf-8"))
        if (s.data_dir / "catalog.json").exists()
        else {}
    )
    now = datetime.now(UTC)
    fresh = []
    for d in cat.values():
        try:
            age = now - datetime.fromisoformat(d["acquired_at"])
        except (ValueError, KeyError):
            continue
        fresh.append(
            {
                "id": d["id"],
                "name": d["name"],
                "acquired_at": d["acquired_at"],
                "age_hours": round(age.total_seconds() / 3600, 1),
                "stale": age > timedelta(days=7) and d["domain"] == "fire",
            }
        )
    recent_failed = (
        db.query(AnalysisJob)
        .filter(AnalysisJob.status == "failed")
        .order_by(AnalysisJob.id.desc())
        .limit(5)
        .all()
    )
    return {
        "uptime_s": round(time.time() - _STARTED),
        "requests_total": int(total),
        "server_errors_total": int(errors),
        "mean_latency_ms": round(lat_sum / lat_cnt * 1000, 1) if lat_cnt else None,
        "jobs": counts,
        "jobs_mode": "inline thread pool" if s.run_jobs_inline else "dedicated worker",
        "recent_failed_jobs": [
            {"id": j.id, "kind": j.kind, "error": j.error, "finished_at": j.finished_at}
            for j in recent_failed
        ],
        "data_freshness": sorted(fresh, key=lambda f: -f["age_hours"]),
        "database": "postgresql+postgis" if is_postgres() else "sqlite",
        "note": "Technical monitoring of the platform — not environmental risk monitoring.",
    }


@router.get("/monitoring/audit", tags=["system"])
def audit_log(db: Session = Depends(get_db), _: User = Depends(require_role("admin"))):
    return [
        {"at": a.created_at, "actor": a.actor, "action": a.action, "target": a.target, "details": a.details}
        for a in db.query(AuditLog).order_by(AuditLog.id.desc()).limit(200)
    ]
