"""Sentinel-2 radiometric offset: the pixels decide, not the catalogue metadata."""

import numpy as np
import pytest
import rasterio
from affine import Affine

from data_engineering.connectors import StacItem
from data_engineering.geospatial.raster import GridSpec
from data_engineering.ingestion import imagery
from data_engineering.pipelines import flood_event, study_areas, vegetation
from data_engineering.preprocessing.radiometry import RadiometricOffsetError, resolve_boa_offset

GRID = GridSpec("EPSG:32630", (10.0, 0.0, 500000.0, 0.0, -10.0, 3350000.0), 40, 40)
TRUE = {"blue": 0.06, "red": 0.20, "nir": 0.25}
DECLARED = {"raster:bands": [{"scale": 1e-4, "offset": -0.1}]}


def _scene(tmp_path, *, dn_offset, flag=None, baseline="05.10", meta=DECLARED, blue=TRUE["blue"]):
    """Local scene whose pixels hold ``reflectance × 10000 + dn_offset``."""
    assets = {}
    for name, value in {**TRUE, "blue": blue, "scl": None}.items():
        dn = 5 if value is None else round(value * 10000) + dn_offset
        path = tmp_path / f"{name}.tif"
        with rasterio.open(
            path,
            "w",
            driver="GTiff",
            dtype="uint16",
            count=1,
            width=40,
            height=40,
            crs=GRID.crs,
            transform=Affine(*GRID.transform),
            nodata=0,
        ) as dst:
            dst.write(np.full((40, 40), dn, dtype="uint16"), 1)
        assets[name] = str(path)
    props = {"s2:processing_baseline": baseline}
    if flag is not None:
        props["earthsearch:boa_offset_applied"] = flag
    return StacItem(
        "SCENE", "sentinel-2-l2a", "2024-04-01T11:00:00Z", [], props, assets, {b: meta for b in TRUE}
    )


def _red(item):
    return imagery._read_s2_item(item, ("red", "nir"), GRID)["red"]


def test_offset_already_removed_is_not_subtracted_again(tmp_path):
    assert np.allclose(_red(_scene(tmp_path, dn_offset=0, flag=True)), TRUE["red"], atol=1e-4)


@pytest.mark.parametrize("flag", [False, None])
def test_offset_still_present_is_subtracted_once(tmp_path, flag):
    assert np.allclose(_red(_scene(tmp_path, dn_offset=1000, flag=flag)), TRUE["red"], atol=1e-4)


def test_offset_present_without_raster_bands_uses_baseline(tmp_path):
    item = _scene(tmp_path, dn_offset=1000, meta={})  # Planetary Computer style metadata
    assert np.allclose(_red(item), TRUE["red"], atol=1e-4)


def test_wrong_flag_is_overruled_by_the_pixels(tmp_path):
    """S2A_30STE_20220715_0_L2A: the flag says the offset is still there, the pixels say it is not."""
    assert np.allclose(_red(_scene(tmp_path, dn_offset=0, flag=False)), TRUE["red"], atol=1e-4)


def test_old_baseline_has_no_offset_and_needs_no_probe(tmp_path, monkeypatch):
    def unexpected(*_):
        raise AssertionError("pixels should not be probed")

    monkeypatch.setattr(imagery, "scene_low_percentile", unexpected)
    meta = {"raster:bands": [{"scale": 1e-4, "offset": 0}]}
    for m in (meta, {}):
        assert np.allclose(
            _red(_scene(tmp_path, dn_offset=0, flag=False, baseline="00.01", meta=m)), TRUE["red"], atol=1e-4
        )


@pytest.mark.parametrize(
    ("flag", "dark"),
    [(False, 1000), (None, 1000), (True, 1600), (True, None)],
    ids=["undecided-flag-false", "undecided-no-flag", "flag-contradicts-pixels", "no-statistic"],
)
def test_ambiguous_offset_raises(flag, dark):
    with pytest.raises(RadiometricOffsetError, match="SCENE"):
        resolve_boa_offset("SCENE", -0.1, flag, dark)


def test_bright_scene_relies_on_agreeing_flag():
    """S2A_29RQN_20240701_0_L2A: 0.1th percentile exactly 1000, flag true."""
    assert resolve_boa_offset("SCENE", -0.1, True, 1000) == 0.0


def test_ambiguous_scene_stops_the_pipelines(tmp_path, monkeypatch):
    """It must not be skipped like an unreadable scene, nor recorded as one failed year or step."""
    item = _scene(tmp_path, dn_offset=0, flag=False, blue=0.1)
    monkeypatch.setenv("TM_DATA_DIR", str(tmp_path / "data"))
    monkeypatch.setattr(imagery, "search_s2", lambda *a, **k: [item])
    with pytest.raises(RadiometricOffsetError):
        vegetation.run("draa_zagora")
    builder = flood_event.StackBuilder(study_areas.IRIQUI_2024, tmp_path / "flood")
    with pytest.raises(RadiometricOffsetError):
        builder.step("post_event_water", builder.post_event_water)
