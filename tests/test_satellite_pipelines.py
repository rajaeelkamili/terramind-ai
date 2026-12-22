"""Satellite pipelines (flood event stack, annual vegetation) on tiny rasters written for the test.

The scene is a made-up plain with a lake that grows after a made-up flood: the expected masks are therefore known.
No pixel here is a satellite observation, and no request leaves the machine.
"""

from __future__ import annotations

import json
from dataclasses import replace

import numpy as np
import pandas as pd
import pytest
import rasterio

from data_engineering.connectors import StacItem
from data_engineering.connectors.base import ConnectorError
from data_engineering.geospatial.raster import grid_from_bbox
from data_engineering.ingestion import imagery
from data_engineering.pipelines import flood_event, vegetation
from data_engineering.pipelines.study_areas import DRAA_OASES, IRIQUI_2024
from data_engineering.provenance import Catalog

BBOX = (-6.60, 29.70, -6.55, 29.74)
AREA = replace(
    IRIQUI_2024,
    key="test_area",
    name="Test plain",
    event="Invented flood",
    bbox=BBOX,
    historical_years=(2018, 2019, 2020),
    references=(),
)
GRID = grid_from_bbox(BBOX, AREA.resolution_m)
H, W = GRID.shape
LAKE = np.zeros((H, W), bool)
LAKE[10:20, 10:20] = True  # permanent water
FLOODED = LAKE.copy()
FLOODED[10:20, 20:30] = True  # covered after the event only
LAND_DN = {"blue": 600, "green": 1200, "red": 2000, "nir": 2500, "swir16": 3000, "swir22": 2800}
WATER_DN = {"blue": 600, "green": 1500, "red": 800, "nir": 400, "swir16": 200, "swir22": 150}


class Archive:
    """Writes rasters on the analysis grid and answers catalogue searches with them."""

    def __init__(self, root):
        self.root = root
        self.searches: list[tuple[str, str]] = []
        self.refuse: set[str] = set()  # date ranges the catalogue fails on

    def tif(self, name, arr, dtype):
        path = self.root / f"{name}.tif"
        if not path.exists():
            opts = dict(driver="GTiff", dtype=dtype, count=1, width=W, height=H)
            with rasterio.open(path, "w", crs=GRID.crs, transform=GRID.affine, **opts) as dst:
                dst.write(arr.astype(dtype), 1)
        return str(path)

    def item(self, name, when, assets, cloud=1.0):
        props = {"s2:processing_baseline": "02.00", "eo:cloud_cover": cloud}
        return StacItem(name, "test", f"{when}T11:00:00Z", list(BBOX), props, assets, {})

    def s2(self, name, when, water):
        assets = {
            b: self.tif(f"{name}_{b}", np.where(water, WATER_DN[b], LAND_DN[b]), "uint16") for b in LAND_DN
        }
        scl = np.where(water, 6, 5)
        scl[0, :] = 9  # a line of cloud
        assets["scl"] = self.tif(f"{name}_scl", scl, "uint8")
        return self.item(name, when, assets)

    def search(self, collection, bbox, window, limit=100, query=None):
        self.searches.append((collection, window))
        if window in self.refuse:
            raise ConnectorError("result page too large")
        start = window[:10]
        if collection == "sentinel-2-l2a":
            if start >= "2024-09":
                return [self.s2("after", "2024-10-01", FLOODED)]
            return [self.s2("dry1", start, LAKE), self.s2("dry2", start, LAKE)]
        if collection == "sentinel-1-rtc":
            water = FLOODED if start >= "2024-09" else LAKE
            rng = np.random.default_rng(0)
            vv = np.where(water, 0.004, 0.1) * rng.uniform(0.9, 1.1, (H, W))
            return [self.item(f"s1_{start}", start, {"vv": self.tif(f"s1_{start}", vv, "float32")})]
        if collection == "cop-dem-glo-30":
            rows, cols = np.mgrid[0:H, 0:W]
            return [
                self.item("dem", "2012-01-01", {"data": self.tif("dem", 500 + rows + 0.5 * cols, "float32")})
            ]
        if collection == "esa-worldcover":
            code = np.where(LAKE, 80, 60)
            return [self.item("wc", "2021-01-01", {"map": self.tif("wc", code, "uint8")})]
        raise AssertionError(collection)

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False


class FakePower:
    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False

    def daily(self, lon, lat, start, end, params):
        assert params == ("PRECTOTCORR",)
        return pd.DataFrame({"PRECTOTCORR": [10.0, 30.0]}, index=pd.to_datetime(["2024-09-07", "2024-09-08"]))


@pytest.fixture
def archive(tmp_path, monkeypatch):
    monkeypatch.setenv("TM_DATA_DIR", str(tmp_path / "data"))
    (tmp_path / "scenes").mkdir()
    a = Archive(tmp_path / "scenes")
    monkeypatch.setattr(imagery, "EarthSearchConnector", lambda: a)
    monkeypatch.setattr(imagery, "PlanetaryComputerConnector", lambda: a)
    monkeypatch.setattr(flood_event, "NasaPowerConnector", FakePower)
    rain = a.tif("chirps", np.full((H, W), 42.0), "float32")
    monkeypatch.setattr(flood_event, "CHIRPS_MONTHLY", rain)
    monkeypatch.setitem(flood_event.FLOOD_AREAS, AREA.key, AREA)
    return a


# ------------------------------------------------------------------------------------------------ flood event
def test_flood_stack_labels_only_the_newly_covered_pixels(archive, tmp_path, capsys):
    flood_event.main(["--area", AREA.key])
    printed = json.loads(capsys.readouterr().out)
    assert set(printed.values()) == {"ok"}, printed

    out = tmp_path / "data" / "flood" / AREA.key
    with np.load(out / "stack.npz") as z:
        layers = {k: z[k] for k in z.files}
    label = layers["flood_label"]
    assert np.isnan(label[0]).all()  # under the cloud: unknown, not "dry"
    assert np.array_equal(label[1:] == 1, (FLOODED & ~LAKE)[1:])
    assert np.array_equal(layers["hist_water_frequency"][1:] == 1, LAKE[1:])
    assert np.allclose(layers["power_event_precip_mm"], 40) and np.allclose(
        layers["power_max_daily_precip_mm"], 30
    )
    assert np.allclose(layers["chirps_month_precip_mm"], 42)
    assert np.array_equal(layers["lc_water"] == 1, LAKE)

    m = json.loads((out / "manifest.json").read_text(encoding="utf-8"))
    # what was seen after the event may build the label, never feed the model
    for name in ("post_mndwi", "post_water", "post_s1_vv_db", "post_s1_water", "pre_water"):
        assert m["layers"][name] == "label_source"
    assert m["layers"]["flood_label"] == "target"
    assert m["steps"]["cross_sensor_agreement"]["iou_s2_vs_s1"] > 0.7
    assert m["steps"]["historical"]["years_used"] == 3
    assert (out / "layers" / "flood_label.tif").exists()
    ids = set(Catalog().load())
    assert {f"flood.{AREA.key}.{k}" for k in ("post_water", "terrain", "chirps", "power")} <= ids


def test_a_failed_step_is_recorded_and_can_be_run_again(archive, tmp_path, monkeypatch):
    out = tmp_path / "stack"

    class NoPower(FakePower):
        def daily(self, *a, **k):
            raise ConnectorError("service closed")

    monkeypatch.setattr(flood_event, "NasaPowerConnector", NoPower)
    monkeypatch.setattr(flood_event, "CHIRPS_MONTHLY", str(tmp_path / "absent.tif"))
    m = flood_event.StackBuilder(AREA, out).run()
    assert m["steps"]["meteorology"]["status"] == "failed"
    assert "service closed" in m["steps"]["meteorology"]["error"]
    assert "power_event_precip_mm" not in m["layers"]  # missing, not replaced by a value

    monkeypatch.setattr(flood_event, "NasaPowerConnector", FakePower)
    before = len(archive.searches)
    m = flood_event.StackBuilder(AREA, out).run(only=["meteorology"])
    assert m["steps"]["meteorology"]["status"] == "ok"
    assert m["steps"]["meteorology"]["chirps"]["status"] == "failed"  # still absent, and still said
    assert "power_event_precip_mm" in m["layers"] and "elevation_m" in m["layers"]
    assert len(archive.searches) == before  # nothing else was downloaded again


def test_historical_falls_back_to_months_and_names_the_years_it_skips(archive, tmp_path):
    whole = "{y}-01-01T00:00:00Z/{y}-04-30T23:59:59Z"
    archive.refuse = {whole.format(y=2018), whole.format(y=2019)}
    archive.refuse |= {f"2019-{m:02d}-01T00:00:00Z/2019-{m:02d}-{d}T23:59:59Z" for m, d in ((1, 31), (2, 28), (3, 31), (4, 30))}  # fmt: skip
    meta = flood_event.StackBuilder(AREA, tmp_path / "s").historical()
    assert meta["years_used"] == 2 and list(meta["years_skipped"]) == [2019]


def test_steps_without_any_scene_say_so(archive, tmp_path, monkeypatch):
    monkeypatch.setattr(archive, "search", lambda *a, **k: [])
    b = flood_event.StackBuilder(AREA, tmp_path / "s")
    with pytest.raises(RuntimeError, match="no Sentinel-1"):
        b.sentinel1()
    with pytest.raises(RuntimeError, match="no historical"):
        b.historical()
    with pytest.raises(ConnectorError, match="no Copernicus DEM"):
        b.terrain()
    with pytest.raises(ConnectorError, match="no ESA WorldCover"):
        b.landcover()
    with pytest.raises(ConnectorError, match="no Sentinel-2 scene"):
        b.post_event_water()
    with pytest.raises(ValueError, match="shape"):
        b.add("wrong", np.zeros((2, 2)), "satellite")


# ------------------------------------------------------------------------------------------------ imagery helpers
def test_composite_stops_once_the_area_is_covered_and_skips_unreadable_scenes(archive):
    good = [archive.s2(f"g{i}", f"2024-04-0{i + 1}", LAKE) for i in range(3)]
    broken = archive.item("broken", "2024-04-09", {"scl": "absent.tif"})
    comp, meta = imagery.s2_composite(
        [broken, *good], GRID, ("green",), "first", workers=1, target_coverage=0.9
    )
    assert meta["scenes"] == ["g0"] and meta["scenes_read"] == 1
    assert np.allclose(comp["green"][1:][~LAKE[1:]], 0.12)

    series = imagery.s2_index_series([good[1], broken], GRID, lambda g: g * 2, ("green",))
    assert [d for d, _ in series] == ["2024-04-02"] and np.nanmax(series[0][1]) == pytest.approx(0.3)


def test_search_ignores_scenes_beside_the_area_and_sorts_by_cloud(archive, monkeypatch):
    cloudy, clear = archive.item("cloudy", "2024-04-01", {}, 9), archive.item("clear", "2024-04-02", {}, 1)
    beside, unknown = archive.item("beside", "2024-04-01", {}), archive.item("unknown", "2024-04-01", {})
    beside.bbox, unknown.bbox = [10, 10, 11, 11], []
    monkeypatch.setattr(archive, "search", lambda *a, **k: [cloudy, beside, unknown, clear])
    assert [i.id for i in imagery.search_s2(BBOX, "x")] == ["clear", "cloudy"]
    assert imagery.search_s1_rtc(BBOX, "x") == []  # no VV band in these


def test_radar_mosaic_masks_empty_pixels_and_refuses_an_unreadable_set(archive):
    vv = np.full((H, W), 0.1)
    vv[5, 5] = 0
    ok = archive.item("ok", "2024-04-02", {"vv": archive.tif("vv", vv, "float32")})
    bad = archive.item("bad", "2024-04-01", {"vv": "absent.tif"})
    arr, meta = imagery.s1_vv_mosaic([ok, bad], GRID)
    assert np.isnan(arr[5, 5]) and arr[6, 6] == pytest.approx(0.1)
    with pytest.raises(ConnectorError, match="no Sentinel-1 RTC scene could be read"):
        imagery.s1_vv_mosaic([bad], GRID)


# ------------------------------------------------------------------------------------------------ vegetation
def test_vegetation_writes_one_composite_per_year_and_reports_the_missing_one(
    archive, tmp_path, monkeypatch, capsys
):
    area = replace(DRAA_OASES, key="test_oasis", bbox=BBOX, years=tuple(range(2015, 2021)))
    monkeypatch.setitem(vegetation.VEGETATION_AREAS, area.key, area)
    archive.refuse = {"2016-03-01T00:00:00Z/2016-04-30T23:59:59Z"}
    vegetation.main(["--area", area.key])
    assert "2016" not in capsys.readouterr().out
    out = tmp_path / "data" / "vegetation" / area.key
    m = json.loads((out / "manifest.json").read_text(encoding="utf-8"))
    assert m["years"]["2016"] == {"status": "failed", "error": "result page too large"}
    with np.load(out / "ndvi_annual.npz") as z:
        assert sorted(z.files) == ["2015", "2017", "2018", "2019", "2020"]
        assert z["2015"][30, 5] == pytest.approx((2500 - 2000) / 4500, abs=1e-3)

    archive.refuse |= {f"{y}-03-01T00:00:00Z/{y}-04-30T23:59:59Z" for y in (2017, 2018)}
    with pytest.raises(RuntimeError, match="fewer than 5"):
        vegetation.run(area.key)
