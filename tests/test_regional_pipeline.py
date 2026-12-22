"""National ingestion pipeline (data_engineering/pipelines/regional.py) with fake connectors.

Every number here is invented to exercise the code: none is an environmental measurement. The real sources are
reached only by the tests marked ``network``.
"""

from __future__ import annotations

import json
from datetime import UTC, datetime

import pandas as pd
import pytest
from shapely.geometry import Point, shape

from data_engineering.connectors.base import ConnectorError
from data_engineering.pipelines import regional
from data_engineering.provenance import Catalog


def square(w: float, s: float, size: float = 2.0) -> dict:
    return {
        "type": "Polygon",
        "coordinates": [[[w, s], [w + size, s], [w + size, s + size], [w, s + size], [w, s]]],
    }


BOUNDARIES = {
    "type": "FeatureCollection",
    "features": [
        {"type": "Feature", "geometry": square(-8, 30), "properties": {"shapeName": "Région Test-Alpha"}},
        {"type": "Feature", "geometry": square(-6, 32), "properties": {"shapeName": "Béni Test"}},
    ],
}


class FakeBoundaries:
    info = type("Info", (), {"homepage": "https://example.test/boundaries"})

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False

    def fetch(self, iso, level, simplified=True):
        assert (iso, level) == ("MAR", "ADM1")
        meta = {"boundarySource": "test", "boundaryLicense": "test licence", "boundaryYearRepresented": 2001}
        return json.loads(json.dumps(BOUNDARIES)), meta


class FakePower:
    """Monthly values depend on the point, so that the region mean can be checked."""

    calls: list[tuple] = []
    fail_current_year = True

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False

    def monthly(self, lon, lat, start_year, end_year):
        FakePower.calls.append(("monthly", end_year))
        if self.fail_current_year and end_year == datetime.now(UTC).year:
            raise ConnectorError("current year not published yet")
        idx = pd.to_datetime(["2001-01-01", "2001-02-01"])
        return pd.DataFrame({"PRECIP_MM": [abs(lon), abs(lat)], "T2M": [1.0, 2.0]}, index=idx)

    def daily(self, lon, lat, start, end):
        idx = pd.to_datetime(["2001-03-01"])
        return pd.DataFrame({"T2M_MAX": [abs(lon)], "RH2M": [50.0]}, index=idx)


class FakeFirms:
    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False

    def recent(self, window):
        assert window == "7d"
        df = pd.DataFrame(
            {
                "longitude": [-7.0, -5.0, 10.0],  # Alpha, Béni, outside every region
                "latitude": [31.0, 33.0, 10.0],
                "sensor": ["TEST"] * 3,
                "acq_datetime": pd.to_datetime(["2001-03-02T10:00", "2001-03-01T22:00", "2001-03-02T00:00"]),
                "confidence": ["n", "h", "l"],
                "frp": [1.5, float("nan"), 3.0],
                "daynight": ["D", "N", "D"],
            }
        )
        df.attrs["errors"] = ["one test feed failed"]
        return df


@pytest.fixture
def data(tmp_path, monkeypatch):
    monkeypatch.setenv("TM_DATA_DIR", str(tmp_path))
    monkeypatch.setattr(regional, "GeoBoundariesConnector", FakeBoundaries)
    monkeypatch.setattr(regional, "NasaPowerConnector", FakePower)
    monkeypatch.setattr(regional, "FirmsConnector", FakeFirms)
    FakePower.calls = []
    return tmp_path


def test_slugify_gives_stable_ascii_ids():
    assert regional.slugify("Région Test-Alpha") == "region-test-alpha"
    assert regional.slugify("  Béni  Mellal-Khénifra ") == "beni-mellal-khenifra"
    # ids must not change between runs: a dash that is not ASCII is dropped, not turned into "-"
    assert regional.slugify("Mellal–Khénifra") == "mellalkhenifra"


def test_sample_points_are_inside_the_region_and_reproducible():
    g = shape(square(-8, 30))
    pts = regional.sample_points(g, n=4)
    assert len(pts) == 4
    assert all(g.contains(Point(x, y)) for x, y in pts)
    assert pts == regional.sample_points(g, n=4)


def test_ingest_regions_writes_ids_and_records_the_source(data):
    assert regional.ingest_regions() == {"regions": 2}
    fc = regional.load_regions()
    ids = [f["properties"]["region_id"] for f in fc["features"]]
    assert ids == ["region-test-alpha", "beni-test"]
    alpha = fc["features"][0]["properties"]
    assert alpha["bbox"] == [-8, 30, -6, 32]
    assert len(alpha["sample_points"]) == 4
    rec = Catalog().load()["shared.regions.adm1"]
    assert rec["license"] == "test licence"
    assert rec["bbox"] == [-8, 30, -4, 34]
    assert rec["origin"] == "observed"


def test_ingest_climate_averages_the_points_and_falls_back_to_last_year(data):
    regional.ingest_regions()
    res = regional.ingest_climate(start_year=2001)
    assert res == {"monthly_rows": 4, "daily_rows": 2}
    # the current year was refused once per point, then the previous year was asked for
    this_year = datetime.now(UTC).year
    asked = [y for kind, y in FakePower.calls if kind == "monthly"]
    assert asked.count(this_year) == 8 and asked.count(this_year - 1) == 8

    m = pd.read_csv(data / "regions" / "climate_monthly.csv")
    fc = regional.load_regions()
    pts = fc["features"][0]["properties"]["sample_points"]
    jan = m[(m.region_id == "region-test-alpha") & (m.time.str.startswith("2001-01"))].PRECIP_MM.item()
    assert jan == pytest.approx(sum(abs(x) for x, _ in pts) / len(pts))
    cat = Catalog().load()
    assert cat["shared.climate.monthly"]["observation_start"] == "2001-01-01"
    assert cat["shared.climate.daily"]["quality"]["rows"] == 2


def test_ingest_firms_keeps_only_detections_inside_morocco(data):
    regional.ingest_regions()
    assert regional.ingest_firms() == {"detections": 2}
    fc = json.loads((data / "regions" / "firms_recent.geojson").read_text(encoding="utf-8"))
    props = [f["properties"] for f in fc["features"]]
    assert [p["region_id"] for p in props] == ["region-test-alpha", "beni-test"]
    assert props[0]["frp"] == 1.5 and props[1]["frp"] is None
    rec = Catalog().load()["fire.firms.recent"]
    assert (rec["observation_start"], rec["observation_end"]) == ("2001-03-01", "2001-03-02")
    assert rec["quality"] == {"detections": 2, "feed_errors": ["one test feed failed"]}
    assert "not confirmed wildfires" in rec["notes"]


def test_main_reports_a_failed_fire_feed_without_stopping(data, monkeypatch, capsys):
    class DownFirms(FakeFirms):
        def recent(self, window):
            raise ConnectorError("feed down")

    monkeypatch.setattr(regional, "FirmsConnector", DownFirms)
    regional.main(["--skip-climate"])
    out = json.loads(capsys.readouterr().out)
    assert out["regions"] == {"regions": 2}
    assert "climate" not in out
    assert out["firms"] == {"status": "failed", "error": "feed down"}
