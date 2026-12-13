import numpy as np

from data_engineering.geospatial import raster, terrain
from data_engineering.preprocessing import optical, sar


def test_utm_zone_for_morocco():
    assert raster.utm_epsg_for(-6.5, 30.0) == 32629
    assert raster.utm_epsg_for(-2.0, 34.0) == 32630


def test_grid_from_bbox_dimensions():
    g = raster.grid_from_bbox((-6.85, 29.62, -6.15, 30.0), 100)
    assert g.crs.endswith("32629")
    assert 600 < g.width < 800 and 350 < g.height < 500
    rt = raster.GridSpec.from_dict(g.to_dict())
    assert rt.width == g.width and rt.height == g.height


def test_slope_of_plane():
    y, x = np.mgrid[0:20, 0:20].astype(float)
    dem = x * 10.0  # 10 m rise per 100 m pixel -> ~5.7 degrees
    slope, _ = terrain.slope_aspect(dem, 100.0)
    assert np.allclose(slope[5:-5, 5:-5], np.degrees(np.arctan(0.1)), atol=0.2)


def test_fill_depressions_removes_pit():
    dem = np.full((7, 7), 10.0)
    dem[3, 3] = 2.0
    filled = terrain.fill_depressions(dem)
    assert filled[3, 3] >= 10.0
    feats = terrain.drainage_features(dem, 100.0)
    assert feats["depression_depth_m"][3, 3] > 7


def test_flow_accumulates_downhill():
    y, x = np.mgrid[0:10, 0:10].astype(float)
    dem = 100 - x  # slopes east
    acc = terrain.d8_flow_accumulation(terrain.fill_depressions(dem))
    assert acc[:, -1].mean() > acc[:, 0].mean()


def test_water_indices_sign():
    green, nir, swir = np.array([0.08]), np.array([0.02]), np.array([0.01])
    assert optical.mndwi(green, swir)[0] > 0
    assert optical.ndwi(green, nir)[0] > 0
    assert optical.ndvi(np.array([0.05]), np.array([0.4]))[0] > 0.7


def test_otsu_separates_bimodal_sar():
    rng = np.random.default_rng(0)
    db = np.concatenate([rng.normal(-22, 1.5, 3000), rng.normal(-9, 2, 7000)])
    t = sar.otsu_threshold(db)
    assert -19 < t < -12
    img = db.reshape(100, 100)
    mask, thr = sar.water_mask_from_db(img)
    assert abs(mask.mean() - 0.3) < 0.05


def test_db_conversion():
    assert np.isclose(sar.to_db(np.array([0.1]))[0], -10.0)
