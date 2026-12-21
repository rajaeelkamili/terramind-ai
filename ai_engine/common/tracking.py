"""Experiment tracking.

Every run is stored as JSON under ``<artifacts>/experiments/`` (the platform's model registry reads
these). If ``MLFLOW_TRACKING_URI`` is set and mlflow is installed, params/metrics are mirrored to MLflow.
"""

from __future__ import annotations

import hashlib
import json
import logging
import math
import os
import platform
import re
import subprocess
import uuid
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from data_engineering import REPO_ROOT, artifacts_dir

log = logging.getLogger("terramind.tracking")


def _git_rev() -> str | None:
    try:
        return subprocess.check_output(  # noqa: S603
            ["git", "rev-parse", "--short", "HEAD"],  # noqa: S607
            cwd=REPO_ROOT,
            text=True,
            stderr=subprocess.DEVNULL,
        ).strip()
    except (OSError, subprocess.CalledProcessError):
        return None


def data_fingerprint(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()[:16]


class Run:
    def __init__(
        self,
        experiment: str,
        name: str,
        params: dict[str, Any] | None = None,
        tags: dict[str, Any] | None = None,
    ):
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
        mirror_to_mlflow(self.record)


def _metric_key(key: str) -> str:
    """MLflow keys allow letters, digits, ``_ - . /`` only: clean each path segment, e.g. "full (+historical)" → "full_historical"."""
    return "/".join(re.sub(r"[^\w.-]+", "_", seg).strip("_") for seg in key.split("/"))[:250]


def _flatten_metrics(prefix: str, value: Any, out: dict[str, float], depth: int = 0) -> None:
    """Numeric leaves of nested metric dicts → ``a.b.c`` keys (MLflow only stores scalars)."""
    if isinstance(value, bool):
        return
    if isinstance(value, int | float):
        if not math.isnan(value):
            out[_metric_key(prefix)] = float(value)
    elif isinstance(value, dict) and depth < 4:
        for k, v in value.items():
            _flatten_metrics(f"{prefix}.{k}" if prefix else str(k), v, out, depth + 1)


def mirror_to_mlflow(record: dict[str, Any]) -> str:
    """Copy one run record to the MLflow server named by ``MLFLOW_TRACKING_URI``.

    Idempotent: a run already mirrored (tag ``terramind_run_id``) is skipped. Returns
    "mirrored", "exists", "disabled" or "failed". Never raises: tracking must not break a training run.
    """
    uri = os.environ.get("MLFLOW_TRACKING_URI")
    if not uri:
        return "disabled"
    try:
        import mlflow  # type: ignore
    except ImportError:
        return "disabled"
    try:
        mlflow.set_tracking_uri(uri)
        exp = mlflow.set_experiment(record["experiment"])
        found = mlflow.search_runs(
            [exp.experiment_id], filter_string=f"tags.terramind_run_id = '{record['run_id']}'", max_results=1
        )
        if len(found):
            return "exists"
        metrics: dict[str, float] = {}
        _flatten_metrics("", record.get("metrics", {}), metrics)
        with mlflow.start_run(run_name=record.get("name")):
            mlflow.set_tags(
                {
                    "terramind_run_id": record["run_id"],
                    "status": record.get("status", ""),
                    **{f"tm.{k}": str(v)[:250] for k, v in (record.get("tags") or {}).items()},
                }
            )
            mlflow.log_params({k: str(v)[:250] for k, v in (record.get("params") or {}).items()})
            items = list(metrics.items())
            for i in range(0, len(items), 500):  # MLflow batch limit
                mlflow.log_metrics(dict(items[i : i + 500]))
        return "mirrored"
    except Exception as exc:
        log.warning("MLflow mirroring failed: %s", exc)
        return "failed"


def sync_mlflow() -> dict[str, int]:
    """Mirror every stored run record to MLflow (back-fills runs made while the server was unreachable)."""
    counts: dict[str, int] = {}
    for r in list_runs():
        st = mirror_to_mlflow(r)
        counts[st] = counts.get(st, 0) + 1
    return counts


def list_runs(experiment: str | None = None) -> list[dict[str, Any]]:
    d = artifacts_dir() / "experiments"
    if not d.exists():
        return []
    runs = [json.loads(p.read_text(encoding="utf-8")) for p in sorted(d.glob("*.json"))]
    return [r for r in runs if experiment is None or r.get("experiment") == experiment]


if __name__ == "__main__":  # python -m ai_engine.common.tracking sync-mlflow
    import sys

    if sys.argv[1:] == ["sync-mlflow"]:
        logging.basicConfig(level=logging.INFO)
        print(json.dumps(sync_mlflow()))
    else:
        print("usage: python -m ai_engine.common.tracking sync-mlflow")
        sys.exit(2)
