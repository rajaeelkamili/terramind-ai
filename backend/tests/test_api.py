API = "/api/v1"


def test_health_and_openapi(client):
    r = client.get(f"{API}/health")
    assert r.status_code == 200 and r.json()["status"] in ("ok", "degraded")
    assert "x-request-id" in {k.lower() for k in r.headers}
    spec = client.get("/api/openapi.json").json()
    assert spec["info"]["title"] == "TerraMind AI API"
    assert any(p.startswith("/api/v1/flood") for p in spec["paths"])


def test_liveness_needs_no_database(client):
    from app.database.session import get_db

    def broken():
        raise RuntimeError("database down")

    client.app.dependency_overrides[get_db] = broken
    try:
        assert client.get(f"{API}/health/live").json() == {"status": "alive"}
        # the full check does use the database: with it cut, the request fails
        try:
            failed = client.get(f"{API}/health").status_code >= 500
        except RuntimeError:
            failed = True
        assert failed
    finally:
        client.app.dependency_overrides.pop(get_db, None)


def test_security_headers(client):
    r = client.get(f"{API}/health")
    assert r.headers.get("x-content-type-options") == "nosniff"


def test_metrics_endpoint(client):
    assert "terramind" in client.get("/metrics").text


def test_login_rejects_bad_password(client, admin_headers):
    r = client.post(f"{API}/auth/login", json={"email": "admin@example.org", "password": "wrong"})
    assert r.status_code == 401
    assert "traceback" not in r.text.lower()


def test_me(client, admin_headers):
    assert client.get(f"{API}/auth/me", headers=admin_headers).json()["role"] == "admin"
    assert client.get(f"{API}/auth/me").status_code == 401
    assert client.get(f"{API}/auth/me", headers={"Authorization": "Bearer garbage"}).status_code == 401


def test_validation_errors_are_structured(client):
    r = client.post(f"{API}/auth/login", json={"email": "not-an-email", "password": "x"})
    assert r.status_code == 422
    assert r.json()["error"]["code"] == "validation_error"
    r = client.get(f"{API}/regions/at", params={"lon": 999, "lat": 0})
    assert r.status_code == 422


def test_weak_password_rejected(client, admin_headers):
    r = client.post(
        f"{API}/auth/users",
        headers=admin_headers,
        json={"email": "x@example.org", "password": "short", "role": "viewer"},
    )
    assert r.status_code == 422


def test_rbac_jobs(client, viewer_headers, analyst_headers):
    body = {"kind": "regional_analyses", "params": {}}
    assert client.post(f"{API}/jobs", json=body).status_code == 401
    assert client.post(f"{API}/jobs", json=body, headers=viewer_headers).status_code == 403
    r = client.post(f"{API}/jobs", json=body, headers=analyst_headers)
    assert r.status_code == 202 and r.json()["status"] == "queued"
    jid = r.json()["id"]
    assert client.get(f"{API}/jobs/{jid}").json()["kind"] == "regional_analyses"
    assert (
        client.post(f"{API}/jobs", json={"kind": "rm_rf", "params": {}}, headers=analyst_headers).status_code
        == 422
    )


def test_only_admin_can_create_users_and_read_audit(client, analyst_headers, admin_headers):
    r = client.post(
        f"{API}/auth/users",
        headers=analyst_headers,
        json={"email": "y@example.org", "password": "long-enough-pw", "role": "admin"},
    )
    assert r.status_code == 403
    assert client.get(f"{API}/monitoring/audit", headers=analyst_headers).status_code == 403
    rows = client.get(f"{API}/monitoring/audit", headers=admin_headers).json()
    assert any(a["action"] == "job_submitted" for a in rows)


def test_missing_analyses_are_reported_not_invented(client):
    for path in ("/drought/summary", "/fire/summary", "/drought/forecast-benchmark"):
        r = client.get(API + path)
        assert r.status_code == 404, path
        assert r.json()["error"]["code"] == "not_available"


def test_unknown_routes_and_ids(client):
    assert client.get(f"{API}/datasets/does-not-exist").status_code == 404
    assert client.get(f"{API}/reports/99999").status_code == 404
    assert client.get(f"{API}/maps/layers/nope/image.png").status_code == 404


def test_synthetic_flood_area_is_labelled(client):
    areas = client.get(f"{API}/flood/areas").json()
    demo = next(a for a in areas if a["key"] == "synthetic_demo")
    assert demo["origin"] == "synthetic"
    layers = client.get(f"{API}/maps/layers").json()
    flood_layers = [lay for lay in layers if lay["id"].startswith("flood.synthetic_demo.")]
    assert flood_layers and all(lay["origin"] == "synthetic" for lay in flood_layers)


def test_layer_png_and_value(client):
    lay = next(
        lay
        for lay in client.get(f"{API}/maps/layers").json()
        if lay["id"].startswith("flood.synthetic_demo.") and lay["kind"] == "raster"
    )
    r = client.get(lay["image_url"])
    assert r.status_code == 200 and r.headers["content-type"] == "image/png" and r.content[:4] == b"\x89PNG"
    b = lay["bounds"]
    v = client.get(
        f"{API}/maps/layers/{lay['id']}/value", params={"lon": (b[0] + b[2]) / 2, "lat": (b[1] + b[3]) / 2}
    )
    assert v.status_code == 200


def test_flood_inspect_without_model(client):
    m = client.get(f"{API}/flood/synthetic_demo/manifest").json()
    b = m["bounds_wgs84"]
    r = client.get(
        f"{API}/flood/synthetic_demo/inspect", params={"lon": (b[0] + b[2]) / 2, "lat": (b[1] + b[3]) / 2}
    ).json()
    assert r["inside"] is True and r["origin"] == "synthetic"
    assert r.get("model") is None  # no model trained in this test environment -> nothing invented
    out = client.get(f"{API}/flood/synthetic_demo/inspect", params={"lon": 10.0, "lat": 50.0}).json()
    assert out["inside"] is False


def test_flood_report_not_available_before_training(client):
    r = client.get(f"{API}/flood/synthetic_demo/report")
    assert r.status_code == 404


def test_models_registry_has_no_fabricated_metrics(client):
    for m in client.get(f"{API}/models").json():
        if m["maturity"] == "unavailable":
            assert not any(k in m["metrics"] for k in ("pr_auc", "roc_auc", "f1", "mae"))


def test_insights_list_unavailable_evidence(client):
    d = client.get(f"{API}/insights").json()
    assert "unavailable" in d and isinstance(d["insights"], list)


def test_connectors_listed_without_secrets(client):
    srcs = client.get(f"{API}/datasets/sources").json()
    keys = {s["key"] for s in srcs}
    assert {"nasa_power", "nasa_firms"} <= keys and len(keys) >= 6
    text = str(srcs).lower()
    assert "password" not in text or "cdse_password" in text  # env var *names* only, never values


def test_system_monitoring(client):
    s = client.get(f"{API}/monitoring/system").json()
    assert s["database"] == "sqlite" and "jobs" in s
