"""Application settings (12-factor: environment variables prefixed TM_, optionally from .env)."""

from __future__ import annotations

from functools import lru_cache
from pathlib import Path
from typing import Annotated

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict

REPO_ROOT = Path(__file__).resolve().parents[3]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="TM_", env_file=(REPO_ROOT / ".env"), extra="ignore")

    env: str = "development"
    log_level: str = "INFO"
    data_mode: str = "real"  # real | demo
    app_name: str = "TerraMind AI"
    version: str = "0.1.0"

    secret_key: str = "dev-insecure-secret-change-me"  # noqa: S105 — dev placeholder; refused in production by check_production_safety()
    access_token_minutes: int = 60
    cors_origins: Annotated[list[str], NoDecode] = Field(
        default_factory=lambda: ["http://localhost:5173", "http://localhost:8080"]
    )
    rate_limit_per_minute: int = 240
    watch_files: bool = True  # check result files in the background instead of during requests

    admin_email: str = "admin@terramind.local"
    admin_password: str = "change-me-admin"  # noqa: S105 — dev placeholder; refused in production

    database_url: str = f"sqlite:///{(REPO_ROOT / 'data' / 'terramind.db').as_posix()}"
    redis_url: str | None = None
    data_dir: Path = REPO_ROOT / "data"
    artifacts_dir: Path = REPO_ROOT / "artifacts"
    job_workers: int = 2
    run_jobs_inline: bool = True  # False when a dedicated worker container consumes the queue

    @field_validator("cors_origins", mode="before")
    @classmethod
    def _split(cls, v):
        if isinstance(v, str):
            return [s.strip() for s in v.split(",") if s.strip()]
        return v

    @property
    def is_production(self) -> bool:
        return self.env == "production"

    def check_production_safety(self) -> None:
        if self.is_production and (
            self.secret_key.startswith("dev-") or self.secret_key == "change-me-in-production"  # noqa: S105
        ):
            raise RuntimeError("TM_SECRET_KEY must be set to a strong random value in production")
        if self.is_production and self.admin_password in ("change-me-admin", ""):
            raise RuntimeError("TM_ADMIN_PASSWORD must be changed in production")


@lru_cache
def get_settings() -> Settings:
    import os

    s = Settings()
    # the data/AI packages read these env vars directly
    os.environ.setdefault("TM_DATA_DIR", str(s.data_dir))
    os.environ.setdefault("TM_ARTIFACTS_DIR", str(s.artifacts_dir))
    return s
