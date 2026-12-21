"""Smoke test of the API against whatever database TM_DATABASE_URL points to (used in CI with PostGIS)."""

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT), str(ROOT / "backend")]

from app.main import create_app  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

with TestClient(create_app()) as c:
    for path in (
        "/api/v1/health",
        "/api/v1/datasets",
        "/api/v1/datasets/sources",
        "/api/v1/regions",
        "/api/v1/models",
        "/api/v1/maps/layers",
        "/api/v1/insights",
    ):
        r = c.get(path)
        print(f"{r.status_code} {path}")
        assert r.status_code == 200, r.text
    h = c.get("/api/v1/health").json()
    print("database:", h["checks"]["database"])
    assert h["checks"]["database"]["ok"]
print("smoke test passed")
