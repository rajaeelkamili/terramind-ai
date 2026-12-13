"""Experiment tracking.

Every run is stored as JSON under ``<artifacts>/experiments/`` (the platform's model registry reads
these). If ``MLFLOW_TRACKING_URI`` is set and mlflow is installed, params/metrics are mirrored to MLflow.
"""

from __future__ import annotations

import hashlib
import json
import logging
import os
import platform
import subprocess
import uuid
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from data_engineering import REPO_ROOT, artifacts_dir

log = logging.getLogger("terramind.tracking")


def _git_rev() -> str | None:
    try:
        return subprocess.check_output(["git", "rev-parse", "--short", "HEAD"], cwd=REPO_ROOT, text=True, stderr=subprocess.DEVNULL).strip()  # noqa: S603,S607
    except (OSError, subprocess.CalledProcessError):
        return None


def data_fingerprint(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()[:16]


class Run:
    def __init__(self, experiment: str, name: str, params: dict[str, Any] | None = None, tags: dict[str, Any] | None = None):
        self.id = f"{datetime.now(UTC).strftime('%Y%m%dT%H%M%S')}-{uuid.uuid4().hex[:6]}"
        self.record: dict[str, Any] = {
            "run_id": self.id,
            "experiment": experiment,
            "name": name,
            "started_at": datetime.now(UTC).isoformat(timespec="seconds"),
            "params": params or {},
            "tags": {"git": _git_rev(), "python": platform.python_version(), **(tags or {})},
            "metrics": {},
            "artifacts": [],
        }

    def log_params(self, **p) -> None:
        self.record["params"].update(p)

    def log_metrics(self, key: str, metrics: dict[str, Any]) -> None:
        self.record["metrics"][key] = metrics

    def log_artifact(self, path: Path | str) -> None:
        self.record["artifacts"].append(str(path))

    def finish(self, status: str = "completed") -> Path:
        self.record["finished_at"] = datetime.now(UTC).isoformat(timespec="seconds")
        self.record["status"] = status
        out = artifacts_dir() / "experiments"
        out.mkdir(parents=True, exist_ok=True)
        p = out / f"{self.id}.json"
        p.write_text(json.dumps(self.record, indent=2, default=str), encoding="utf-8")
        self._mirror_mlflow()
        return p

    def _mirror_mlflow(self) -> None:
        uri = os.environ.get("MLFLOW_TRACKING_URI")
        if not uri:
            return
        try:
            import mlflow  # type: ignore
        except ImportError:
            return
        try:
            mlflow.set_tracking_uri(uri)
            mlflow.set_experiment(self.record["experiment"])
            with mlflow.start_run(run_name=self.record["name"]):
                mlflow.log_params({k: str(v)[:250] for k, v in self.record["params"].items()})
                for key, m in self.record["metrics"].items():
                    for mk, mv in (m or {}).items():
                        if isinstance(mv, int | float) and mv is not None:
                            mlflow.log_metric(f"{key}.{mk}"[:250].replace("+", "_"), float(mv))
        except Exception as exc:  # tracking must never break a training run
            log.warning("MLflow mirroring failed: %s", exc)


def list_runs(experiment: str | None = None) -> list[dict[str, Any]]:
    d = artifacts_dir() / "experiments"
    if not d.exists():
        return []
    runs = [json.loads(p.read_text(encoding="utf-8")) for p in sorted(d.glob("*.json"))]
    return [r for r in runs if experiment is None or r.get("experiment") == experiment]
