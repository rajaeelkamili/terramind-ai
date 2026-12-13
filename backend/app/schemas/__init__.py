"""Typed API contracts (Pydantic v2). Mirrored on the frontend in ``frontend/src/types/api.ts``."""

from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

Origin = Literal["observed", "derived", "model", "synthetic"]


class ORM(BaseModel):
    model_config = ConfigDict(from_attributes=True)


# ---------------------------------------------------------------- auth
class LoginIn(BaseModel):
    email: str = Field(pattern=r"^[^@\s]{1,64}@[^@\s]{1,190}\.[a-z]{2,24}$", max_length=255)
    password: str = Field(min_length=1, max_length=128)


class TokenOut(BaseModel):
    access_token: str
    token_type: str = "bearer"  # noqa: S105
    expires_in: int
    user: UserOut


class UserOut(ORM):
    id: int
    email: str
    full_name: str
    role: str
    is_active: bool


class UserCreate(BaseModel):
    email: str = Field(pattern=r"^[^@\s]{1,64}@[^@\s]{1,190}\.[a-z]{2,24}$", max_length=255)
    full_name: str = Field(default="", max_length=255)
    password: str = Field(min_length=10, max_length=72)
    role: Literal["viewer", "analyst", "admin"] = "viewer"


# ---------------------------------------------------------------- catalog
class DatasetOut(ORM):
    id: str
    name: str
    domain: str
    origin: Origin
    source: str
    source_url: str
    source_key: str | None
    format: str
    license: str
    acquired_at: str
    observation_start: str | None
    observation_end: str | None
    bbox: list[float] | None
    spatial_resolution: str
    crs: str
    files: list[str]
    parents: list[str]
    processing: list[dict[str, Any]]
    quality: dict[str, Any]
    status: str
    notes: str


class DataSourceOut(ORM):
    key: str
    name: str
    provider: str
    homepage: str
    license: str
    auth: str
    credentials_configured: bool
    meta: dict[str, Any]


class ProvenanceNode(BaseModel):
    id: str
    name: str
    kind: Literal["source", "dataset", "model", "output"]
    origin: str | None = None


class ProvenanceOut(BaseModel):
    nodes: list[ProvenanceNode]
    edges: list[tuple[str, str]]


# ---------------------------------------------------------------- regions
class RegionOut(ORM):
    id: str
    name: str
    level: str
    centroid_lon: float
    centroid_lat: float
    bbox: list[float]


# ---------------------------------------------------------------- models / experiments
class ModelVersionOut(ORM):
    id: str
    name: str
    domain: str
    version: str
    maturity: str
    task: str
    algorithm: str
    modalities: list[str]
    features: list[str]
    training_datasets: list[str]
    metrics: dict[str, Any]
    artifact_path: str | None
    run_id: str | None
    limitations: list[str]
    created_at: datetime
    updated_at: datetime


class ExperimentOut(ORM):
    run_id: str
    experiment: str
    name: str
    status: str
    params: dict[str, Any]
    metrics: dict[str, Any]
    tags: dict[str, Any]
    started_at: str
    finished_at: str


# ---------------------------------------------------------------- jobs
class JobIn(BaseModel):
    kind: str = Field(pattern=r"^[a-z_]{3,40}$")
    params: dict[str, Any] = Field(default_factory=dict)

    @field_validator("params")
    @classmethod
    def _small(cls, v):
        if len(str(v)) > 2000:
            raise ValueError("params too large")
        return v


class JobOut(ORM):
    id: int
    kind: str
    params: dict[str, Any]
    status: str
    progress: str
    result: dict[str, Any] | None
    error: str | None
    worker: str | None
    created_at: datetime
    started_at: datetime | None
    finished_at: datetime | None


# ---------------------------------------------------------------- reports
class ReportIn(BaseModel):
    scope: Literal["region", "flood_area"]
    scope_id: str = Field(pattern=r"^[a-z0-9_\-]{2,80}$")


class ReportOut(ORM):
    id: int
    title: str
    scope: str
    scope_id: str
    content: dict[str, Any]
    created_at: datetime


# ---------------------------------------------------------------- health
class HealthOut(BaseModel):
    status: Literal["ok", "degraded"]
    version: str
    env: str
    data_mode: str
    checks: dict[str, Any]


TokenOut.model_rebuild()
