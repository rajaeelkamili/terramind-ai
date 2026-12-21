"""Regression tests for the problems found by the December 2026 technical audit."""

import json

from ai_engine.common import tracking


def test_health_reports_optional_services_without_failing(client, monkeypatch):
    # an unreachable MLflow server is reported, but the API stays "ok" (only the database is fatal)
    monkeypatch.setenv("MLFLOW_TRACKING_URI", "http://127.0.0.1:9")
    body = client.get("/api/v1/health").json()
    assert body["status"] == "ok"
    assert body["checks"]["mlflow"]["ok"] is False
    monkeypatch.delenv("MLFLOW_TRACKING_URI")
    assert "mlflow" not in client.get("/api/v1/health").json()["checks"]


def test_region_name_uses_official_name(tmp_path, monkeypatch):
    from app.core.config import get_settings
    from app.services import analytics

    regions = get_settings().data_dir / "regions"
    regions.mkdir(parents=True, exist_ok=True)
    fc = {
        "type": "FeatureCollection",
        "features": [
            {
                "type": "Feature",
                "geometry": None,
                "properties": {"region_id": "beni-mellal-khenifra", "name": "Béni Mellal-Khénifra"},
            }
        ],
    }
    (regions / "morocco_adm1.geojson").write_text(json.dumps(fc), encoding="utf-8")
    try:
        assert analytics.region_name("beni-mellal-khenifra") == "Béni Mellal-Khénifra"
        assert analytics.region_name("unknown-slug") == "unknown-slug"
    finally:
        (regions / "morocco_adm1.geojson").unlink()


def test_mlflow_metrics_are_flattened():
    out: dict[str, float] = {}
    tracking._flatten_metrics(
        "",
        {
            "ablation/full (+historical)/xgboost": {"pooled_oof": {"pr_auc": 0.986, "n": 10, "flag": True}},
            "climatology": {"mae": 19.2, "nan": float("nan")},
        },
        out,
    )
    assert out == {
        "ablation/full_historical/xgboost.pooled_oof.pr_auc": 0.986,
        "ablation/full_historical/xgboost.pooled_oof.n": 10.0,
        "climatology.mae": 19.2,
    }


def test_mlflow_mirroring_disabled_without_uri(monkeypatch):
    monkeypatch.delenv("MLFLOW_TRACKING_URI", raising=False)
    assert tracking.mirror_to_mlflow({"run_id": "x", "experiment": "e", "metrics": {}}) == "disabled"
