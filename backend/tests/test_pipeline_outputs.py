"""End to end: the real analyses run on SYNTHETIC inputs, are loaded in the database, then read through the API.

Nothing here is an observation: the regions, the climate series and the flood basin are generated for the tests.
"""

import json
import shutil

import numpy as np
import pandas as pd
import pytest

API = "/api/v1"
DRY, WET = "synthetic-dry", "synthetic-wet"
AREA = "synthetic_demo"


def _square(lon, lat, size=1.0):
    ring = [[lon, lat], [lon + size, lat], [lon + size, lat + size], [lon, lat + size], [lon, lat]]
    return {"type": "Polygon", "coordinates": [ring]}


def _write_regions(folder):
    features = [
        {
            "type": "Feature",
            "geometry": _square(lon, 31.0),
            "properties": {
                "region_id": rid,
                "name": name,
                "centroid": [lon + 0.5, 31.5],
                "bbox": [lon, 31.0, lon + 1.0, 32.0],
                "sample_points": [[lon + 0.5, 31.5]],
            },
        }
        for rid, name, lon in ((DRY, "Synthetic dry region", -7.0), (WET, "Synthetic wet region", -5.0))
    ]
    fc = {"type": "FeatureCollection", "features": features}
    (folder / "morocco_adm1.geojson").write_text(json.dumps(fc), encoding="utf-8")


def _write_climate(folder):
    rng = np.random.default_rng(7)
    months = pd.date_range("1991-01-01", "2026-11-01", freq="MS")
    days = pd.date_range("2025-11-01", "2026-11-30", freq="D")
    monthly, daily = [], []
    for rid, last_rain, last_heat in ((DRY, 0.05, 14.0), (WET, 4.0, -8.0)):
        season = 40 + 30 * np.cos(2 * np.pi * (months.month.to_numpy() - 1) / 12)
        rain = season * rng.gamma(4.0, 0.25, len(months))
        rain[-3:] = season[-3:] * last_rain  # a clear deficit in one region, a clear excess in the other
        temp = (
            18 - 8 * np.cos(2 * np.pi * (months.month.to_numpy() - 1) / 12) + rng.normal(0, 0.8, len(months))
        )
        monthly.append(pd.DataFrame({"time": months, "PRECIP_MM": rain, "T2M": temp, "region_id": rid}))
        heat = 25 + rng.normal(0, 2, len(days))
        heat[-7:] += last_heat
        daily.append(
            pd.DataFrame({"time": days, "T2M_MAX": heat, "RH2M": 40.0, "WS2M": 3.0, "region_id": rid})
        )
    pd.concat(monthly).to_csv(folder / "climate_monthly.csv", index=False)
    pd.concat(daily).to_csv(folder / "climate_daily.csv", index=False)


def _write_detections(folder):
    def detection(rid, day, frp):
        return {
            "type": "Feature",
            "geometry": {"type": "Point", "coordinates": [-6.5, 31.5]},
            "properties": {
                "region_id": rid,
                "sensor": "SYNTHETIC",
                "acq_datetime": f"2026-11-{day}T02:00:00+00:00",
                "frp": frp,
            },
        }

    fc = {
        "type": "FeatureCollection",
        "acquired_at": "2026-11-30T00:00:00+00:00",
        "features": [detection(DRY, 26, 1.5), detection(DRY, 27, 2.0), detection(WET, 28, 0.5)],
    }
    (folder / "firms_recent.geojson").write_text(json.dumps(fc), encoding="utf-8")


def _write_vegetation(folder):
    """Six years of NDVI: one third declines, one third greens, the rest is bare soil."""
    from data_engineering.geospatial.raster import grid_from_bbox

    grid = grid_from_bbox((-6.0, 31.0, -5.9, 31.1), 500.0)
    rng = np.random.default_rng(1)
    years, third = range(2018, 2026), grid.width // 3
    stack = {}
    for i, year in enumerate(years):
        ndvi = 0.08 + rng.normal(0, 0.002, grid.shape)
        ndvi[:, :third] = 0.60 - 0.05 * i + rng.normal(0, 0.002, (grid.height, third))
        ndvi[:, third : 2 * third] = 0.20 + 0.05 * i + rng.normal(0, 0.002, (grid.height, third))
        stack[str(year)] = ndvi.astype("float32")
    folder.mkdir(parents=True)
    np.savez_compressed(folder / "ndvi_annual.npz", **stack)
    manifest = {
        "area": {"key": folder.name, "name": "SYNTHETIC oasis"},
        "grid": grid.to_dict(),
        "bounds_wgs84": list(grid.bounds_wgs84()),
    }
    (folder / "manifest.json").write_text(json.dumps(manifest), encoding="utf-8")


def _catalog_record(data):
    from data_engineering.provenance import Catalog, DatasetRecord

    common = dict(
        source="Synthetic generator",
        source_url="https://example.org",
        origin="synthetic",
        format="NPZ",
        license="none",
        spatial_resolution="200 m",
        observation_start=None,
        observation_end=None,
        bbox=None,
    )
    catalog = Catalog(data / "catalog.json")
    catalog.upsert(
        DatasetRecord(
            id=f"flood.{AREA}.stack",
            name="Synthetic flood stack",
            domain="flood",
            acquired_at="2026-11-30T00:00:00+00:00",
            parents=["synthetic.terrain"],
            **common,
        )
    )
    catalog.upsert(
        DatasetRecord(
            id="synthetic.fire",
            name="Synthetic detections",
            domain="fire",
            acquired_at="2020-01-01T00:00:00+00:00",
            **common,
        )
    )


@pytest.fixture(scope="module")
def outputs(client):
    """Run every analysis once, load the results, and leave the data folders as they were found."""
    from app.core.config import get_settings
    from app.database.session import SessionLocal
    from app.models import EnvironmentalIndicator, Region
    from app.services import sync

    from ai_engine import analyses
    from ai_engine.flood import experiment

    s = get_settings()
    regions, vegetation = s.data_dir / "regions", s.data_dir / "vegetation"
    manifest = s.data_dir / "flood" / AREA / "manifest.json"
    before = manifest.read_text(encoding="utf-8")
    try:
        regions.mkdir(parents=True, exist_ok=True)
        _write_regions(regions)
        _write_climate(regions)
        _write_detections(regions)
        _write_vegetation(vegetation / "synthetic_oasis")
        _catalog_record(s.data_dir)
        m = json.loads(before)
        m["steps"] |= {
            "post_event_water": {"status": "ok", "water_area_km2": 12.5, "dates": ["2026-11-01"]},
            "cross_sensor_agreement": {
                "iou_s2_vs_s1": 0.71,
                "s2_water_km2": 12.5,
                "s1_water_km2": 11.0,
                "note": "synthetic values",
            },
        }
        manifest.write_text(json.dumps(m), encoding="utf-8")
        summary = {
            "drought": analyses.drought(),
            "fire": analyses.fire(),
            "forecast": analyses.forecast(),
            "land": analyses.land("synthetic_oasis"),
            "flood": experiment.run(AREA, n_folds=3, block_km=2.0, max_train=1500, quick=True),
        }
        with SessionLocal() as db:
            summary["synced"] = {
                "catalog": sync.sync_catalog(db),
                "regions": sync.sync_regions(db),
                "indicators": sync.sync_indicators(db),
                "models": sync.sync_models(db),
            }
        yield summary
    finally:
        manifest.write_text(before, encoding="utf-8")
        shutil.rmtree(regions, ignore_errors=True)
        shutil.rmtree(vegetation, ignore_errors=True)
        (s.data_dir / "catalog.json").unlink(missing_ok=True)
        for name in ("regional", "land_degradation", "flood"):
            shutil.rmtree(s.artifacts_dir / name, ignore_errors=True)
        with SessionLocal() as db:
            db.query(EnvironmentalIndicator).delete()
            db.query(Region).delete()
            db.commit()


def test_every_output_is_loaded_in_the_database(outputs):
    synced = outputs["synced"]
    assert synced["catalog"] == 2 and synced["regions"] == 2
    assert synced["indicators"] > 1000  # three indicators, two regions, one value a month since 2000


def test_drought_separates_the_dry_and_the_wet_region(client, outputs):
    regions = client.get(f"{API}/drought/summary").json()["regions"]
    assert regions[DRY]["spi3"]["value"] < -1.5 and "dry" in regions[DRY]["spi3"]["class"]
    assert regions[WET]["spi3"]["value"] > 1.0 and "wet" in regions[WET]["spi3"]["class"]
    assert "series" not in regions[DRY]  # the summary stays light; the series has its own route
    assert len(client.get(f"{API}/drought/regions/{DRY}").json()["series"]) > 300


def test_indicator_map_reads_one_month_from_the_database(client, outputs):
    latest = client.get(f"{API}/drought/indicator-map", params={"indicator": "spi3"}).json()
    assert latest["month"] == "2026-11" and set(latest["values"]) == {DRY, WET}
    past = client.get(f"{API}/drought/indicator-map", params={"indicator": "spi3", "month": "2010-05"}).json()
    assert past["month"] == "2010-05" and past["values"] != latest["values"]
    assert "2010-05" in latest["available_months"]


def test_fire_summary_counts_detections_by_region(client, outputs):
    f = client.get(f"{API}/fire/summary").json()
    assert f["firms"]["detections"] == 3 and f["firms"]["by_region"] == {DRY: 2, WET: 1}
    assert f["regions"][DRY]["hdw_percentile_in_record"] > 80 > f["regions"][WET]["hdw_percentile_in_record"]
    assert f["susceptibility_model"]["status"] == "not_trained"


def test_region_page_and_map_join_the_indicators(client, outputs):
    page = client.get(f"{API}/regions/{DRY}").json()
    assert page["fire"]["firms_7d"] == 2 and page["drought"]["spi3"]["value"] < -1.5
    features = client.get(f"{API}/regions/geojson").json()["features"]
    props = {f["properties"]["region_id"]: f["properties"] for f in features}
    assert props[DRY]["spi3"] == page["drought"]["spi3"]["value"] and props[WET]["firms_7d"] == 1
    assert "sample_points" not in props[DRY]
    assert client.get(f"{API}/regions/at", params={"lon": -6.5, "lat": 31.5}).json()["region"]["id"] == DRY
    assert client.get(f"{API}/regions/at", params={"lon": 20, "lat": 50}).json()["region"] is None


def test_land_trend_finds_decline_and_greening(outputs):
    a = outputs["land"]
    assert a["persistent_decline"] > 0 and a["greening"] > 0
    # bare soil is left out of the vegetation analysis
    assert a["analysed_vegetated"] < a["study_area"]
    assert a["persistent_decline"] + a["greening"] <= a["analysed_vegetated"] + 0.1


def test_flood_experiment_learns_the_known_rule_and_stays_labelled(outputs):
    rep = outputs["flood"]
    assert rep["origin"] == "synthetic" and "SYNTHETIC" in rep["limitations"][0]
    pooled = rep["fusion"]["early (XGBoost)"]["pooled_oof"]
    assert pooled["roc_auc"] > 0.7  # the label follows a known rule: better than chance on unseen blocks
    assert pooled["pr_auc"] > rep["data"]["prevalence"]
    assert rep["baselines"]["topographic_heuristic"]["pooled_oof"]["roc_auc"] is not None
    assert set(rep["explainability"]["modality_importance"]) == set(rep["model"]["modalities"])


def test_block_size_sensitivity_is_added_to_the_report(client, outputs):
    from ai_engine.flood.experiment import block_sensitivity

    out = block_sensitivity(AREA, blocks_km=(2.0, 3.0), n_folds=3, max_train=800)
    assert set(out["results"]) == {"2 km", "3 km"}
    assert all(0 <= r["pr_auc"] <= 1 for cfg in out["results"].values() for r in cfg.values())
    assert client.get(f"{API}/flood/{AREA}/report").json()["block_size_sensitivity"]["n_folds"] == 3


def test_flood_inspect_explains_the_model(client, outputs):
    b = client.get(f"{API}/flood/{AREA}/manifest").json()["bounds_wgs84"]
    where = {"lon": (b[0] + b[2]) / 2, "lat": (b[1] + b[3]) / 2}
    model = client.get(f"{API}/flood/{AREA}/inspect", params=where).json()["model"]
    assert 0 <= model["in_sample_probability"] <= 1 and 0 <= model["out_of_fold_probability"] <= 1
    shap = [abs(c["shap_logit"]) for c in model["top_contributions"]]
    assert shap and shap == sorted(shap, reverse=True)


def test_registry_marks_the_synthetic_model_as_a_demo(client, outputs):
    models = {m["id"]: m for m in client.get(f"{API}/models").json()}
    assert models[f"flood-susceptibility-xgb@{AREA}"]["maturity"] == "synthetic-demo"
    assert models["precip-forecast-xgb@regional"]["maturity"] == "baseline"
    assert models["sar-water-otsu@baseline"]["metrics"] == {}  # synthetic agreement is never published
    runs = client.get(f"{API}/experiments", params={"experiment": "flood_susceptibility"}).json()
    assert outputs["flood"]["run_id"] in {r["run_id"] for r in runs}


def test_insights_only_repeat_stored_values(client, outputs):
    d = client.get(f"{API}/insights").json()
    assert d["unavailable"] == []
    by_title = {i["title"]: i for i in d["insights"]}
    dry = by_title["Precipitation deficit — Synthetic dry region"]
    assert dry["severity"] == "critical" and f"{dry['evidence']['spi3']:+.2f}" in dry["statement"]
    assert "Wetter than normal — Synthetic wet region" in by_title
    assert by_title["Elevated fire-weather — Synthetic dry region"]["evidence"]["percentile"] >= 80
    fires = by_title["Satellite thermal anomalies (7-day snapshot)"]
    assert fires["evidence"]["detections"] == 3 and "not confirmed wildfires" in fires["caveat"]
    assert "12.5 km²" in by_title["Observed water — SYNTHETIC demonstration basin"]["statement"]
    assert "0.71" in by_title["Cross-sensor agreement (Sentinel-2 vs Sentinel-1)"]["statement"]
    assert {i["domain"] for i in d["insights"]} == {"drought", "fire", "flood", "land_degradation"}


def test_reports_for_a_region_and_a_flood_area(client, outputs, analyst_headers):
    def create(scope, scope_id):
        return client.post(
            f"{API}/reports", headers=analyst_headers, json={"scope": scope, "scope_id": scope_id}
        )

    region = create("region", DRY)
    assert region.status_code == 201 and "Synthetic dry region" in region.json()["title"]
    flood = create("flood_area", AREA)
    assert flood.status_code == 201 and flood.json()["content"]["origin"] == "synthetic"
    assert create("region", "nowhere").status_code == 404
    saved = client.get(f"{API}/reports/{flood.json()['id']}").json()
    assert saved["content"]["run_id"] == outputs["flood"]["run_id"]


def test_provenance_links_source_dataset_and_model(client, outputs):
    p = client.get(f"{API}/datasets/flood.{AREA}.stack/provenance").json()
    kinds = {n["id"]: n["kind"] for n in p["nodes"]}
    assert set(kinds.values()) == {"source", "dataset", "model", "output"}
    assert ["synthetic.terrain", f"flood.{AREA}.stack"] in p["edges"]


def test_monitoring_flags_old_fire_data(client, outputs):
    fresh = {f["id"]: f for f in client.get(f"{API}/monitoring/system").json()["data_freshness"]}
    assert fresh["synthetic.fire"]["stale"] is True
    assert fresh[f"flood.{AREA}.stack"]["stale"] is False
