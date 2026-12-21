"""Backend tests run against an isolated temporary data dir + SQLite DB, with a synthetic flood stack (labelled synthetic)."""

import os
import tempfile
from pathlib import Path

import pytest

_TMP = Path(tempfile.mkdtemp(prefix="tm_test_"))
os.environ.update(
    TM_ENV="test",
    TM_DATA_DIR=str(_TMP / "data"),
    TM_ARTIFACTS_DIR=str(_TMP / "artifacts"),
    TM_DATABASE_URL=f"sqlite:///{(_TMP / 'test.db').as_posix()}",
    TM_RUN_JOBS_INLINE="false",  # jobs are queued, not executed, during API tests
    TM_ADMIN_EMAIL="admin@example.org",
    TM_ADMIN_PASSWORD="test-admin-pass-123",
    TM_SECRET_KEY="test-secret-key-not-for-production-0123456789",
    TM_RATE_LIMIT_PER_MINUTE="100000",
    TM_WATCH_FILES="false",  # tests rewrite files and read them back at once
)
(_TMP / "data").mkdir(parents=True)
(_TMP / "artifacts").mkdir(parents=True)

from ai_engine.common.synthetic import make_synthetic_flood_stack  # noqa: E402

make_synthetic_flood_stack(_TMP / "data" / "flood" / "synthetic_demo")

from app.main import create_app  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402


@pytest.fixture(scope="session")
def client():
    with TestClient(create_app()) as c:
        yield c


def _login(client, email, pw):
    r = client.post("/api/v1/auth/login", json={"email": email, "password": pw})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


@pytest.fixture(scope="session")
def admin_headers(client):
    return _login(client, "admin@example.org", "test-admin-pass-123")


@pytest.fixture(scope="session")
def analyst_headers(client, admin_headers):
    r = client.post(
        "/api/v1/auth/users",
        headers=admin_headers,
        json={"email": "analyst@example.org", "password": "analyst-pass-123", "role": "analyst"},
    )
    assert r.status_code == 201, r.text
    return _login(client, "analyst@example.org", "analyst-pass-123")


@pytest.fixture(scope="session")
def viewer_headers(client, admin_headers):
    client.post(
        "/api/v1/auth/users",
        headers=admin_headers,
        json={"email": "viewer@example.org", "password": "viewer-pass-123", "role": "viewer"},
    )
    return _login(client, "viewer@example.org", "viewer-pass-123")
