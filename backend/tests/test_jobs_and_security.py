import pytest
from app.core import security
from app.core.config import Settings


def test_password_hashing_roundtrip():
    h = security.hash_password("correct horse battery")
    assert h != "correct horse battery"
    assert security.verify_password("correct horse battery", h)
    assert not security.verify_password("wrong", h)


def test_token_roundtrip_and_tamper():
    t = security.create_access_token("a@example.org", "analyst")
    assert security.decode_token(t)["role"] == "analyst"
    with pytest.raises(Exception):
        security.decode_token(t[:-3] + "abc")


def test_production_safety_refuses_default_secrets():
    s = Settings(env="production", secret_key="dev-insecure-secret-change-me", admin_password="x" * 12)
    with pytest.raises(RuntimeError):
        s.check_production_safety()
    s = Settings(env="production", secret_key="a" * 48, admin_password="change-me-admin")
    with pytest.raises(RuntimeError):
        s.check_production_safety()
    Settings(
        env="production", secret_key="a" * 48, admin_password="strong-pass-123"
    ).check_production_safety()


def test_job_queue_claim_and_failure_is_recorded(client, analyst_headers, monkeypatch):
    from app.services import jobs

    r = client.post("/api/v1/jobs", json={"kind": "firms_refresh", "params": {}}, headers=analyst_headers)
    jid = r.json()["id"]

    def boom(params):
        raise RuntimeError("simulated upstream outage")

    monkeypatch.setitem(jobs.JOB_KINDS, "firms_refresh", (boom, jobs.JOB_KINDS["firms_refresh"][1]))
    while (claimed := jobs.claim_next("test-worker")) is not None:
        jobs.execute(claimed)
        if claimed == jid:
            break
    j = client.get(f"/api/v1/jobs/{jid}").json()
    assert j["status"] == "failed"
    assert "simulated upstream outage" in j["error"]
    assert "Traceback" not in j["error"]


def test_rate_limiter_in_memory():
    from app.core.middleware import RateLimitMiddleware

    rl = RateLimitMiddleware(app=None, per_minute=3)
    assert [rl._over_limit("1.2.3.4") for _ in range(4)] == [False, False, False, True]
    assert rl._over_limit("5.6.7.8") is False


def test_cors_origins_from_comma_separated_env(monkeypatch):
    # Docker / Kubernetes pass TM_CORS_ORIGINS as "a,b"; it must not be parsed as JSON.
    from app.core.config import Settings

    monkeypatch.setenv("TM_CORS_ORIGINS", "http://localhost:8080, https://terramind.example.org")
    assert Settings().cors_origins == ["http://localhost:8080", "https://terramind.example.org"]
