"""TerraMind AI — FastAPI application factory."""

from __future__ import annotations

import logging
import sys
from contextlib import asynccontextmanager, suppress
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, Response
from prometheus_client import CONTENT_TYPE_LATEST, generate_latest

# Make the repo-level packages (data_engineering, ai_engine) importable when running from backend/
_ROOT = Path(__file__).resolve().parents[2]
if str(_ROOT) not in sys.path:
    sys.path.insert(0, str(_ROOT))

from .api.v1 import core, domains  # noqa: E402
from .core import files  # noqa: E402
from .core.config import get_settings  # noqa: E402
from .core.logging import configure_logging, request_id_var  # noqa: E402
from .core.middleware import ObservabilityMiddleware, RateLimitMiddleware  # noqa: E402

log = logging.getLogger("terramind.api")


def _init_db() -> None:
    from .database.session import Base, SessionLocal, get_engine
    from .services.sync import sync_all

    eng = get_engine()
    if eng.dialect.name == "sqlite":
        Base.metadata.create_all(eng)  # dev/test convenience; PostgreSQL schema is managed by Alembic
    with SessionLocal() as db:
        res = sync_all(db)
    log.info("startup sync %s", res)


def _warm() -> None:
    """Prepare what every page asks for first."""
    from .services import analytics, insights, layers

    for prepare in (layers.registry, insights.generate, analytics.regions_map_json, analytics.firms_geojson):
        with suppress(analytics.NotAvailable):  # not produced yet
            prepare()


@asynccontextmanager
async def lifespan(app: FastAPI):
    s = get_settings()
    s.check_production_safety()
    _init_db()
    stop_watching = files.watch(_warm) if s.watch_files else None
    try:
        yield
    finally:
        if stop_watching:
            stop_watching()


def create_app() -> FastAPI:
    s = get_settings()
    configure_logging(s.log_level)
    app = FastAPI(
        title="TerraMind AI API",
        version=s.version,
        description=(
            "Multimodal environmental risk intelligence for Morocco. Every result carries an `origin` "
            "(observed | derived | model | synthetic) and source dataset ids. Susceptibility ≠ forecast."
        ),
        lifespan=lifespan,
        docs_url="/api/docs",
        redoc_url="/api/redoc",
        openapi_url="/api/openapi.json",
    )
    app.add_middleware(RateLimitMiddleware, per_minute=s.rate_limit_per_minute, redis_url=s.redis_url)
    app.add_middleware(ObservabilityMiddleware)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=s.cors_origins,
        allow_credentials=False,
        allow_methods=["GET", "POST"],
        allow_headers=["Authorization", "Content-Type", "X-Request-ID"],
    )

    @app.exception_handler(HTTPException)
    async def http_exc(_: Request, exc: HTTPException):
        detail = (
            exc.detail
            if isinstance(exc.detail, dict)
            else {"code": f"http_{exc.status_code}", "message": str(exc.detail)}
        )
        return JSONResponse(
            {"error": detail, "request_id": request_id_var.get()},
            status_code=exc.status_code,
            headers=getattr(exc, "headers", None),
        )

    @app.exception_handler(RequestValidationError)
    async def validation_exc(_: Request, exc: RequestValidationError):
        errs = [{"loc": list(e["loc"]), "msg": e["msg"]} for e in exc.errors()]
        return JSONResponse(
            {
                "error": {"code": "validation_error", "message": "Invalid request", "details": errs},
                "request_id": request_id_var.get(),
            },
            status_code=422,
        )

    @app.exception_handler(Exception)
    async def unhandled(_: Request, exc: Exception):
        log.exception("unhandled error")  # full trace in logs only — never returned to clients
        return JSONResponse(
            {
                "error": {"code": "internal_error", "message": "An internal error occurred."},
                "request_id": request_id_var.get(),
            },
            status_code=500,
        )

    app.include_router(core.router, prefix="/api/v1")
    app.include_router(domains.router, prefix="/api/v1")

    @app.get("/metrics", include_in_schema=False)
    def metrics():
        return Response(generate_latest(), media_type=CONTENT_TYPE_LATEST)

    return app


app = create_app()
