import numpy as np
import pandas as pd
import pytest

from data_engineering.validation import geo, timeseries


def test_bbox_validation_accepts_morocco_and_rejects_inverted():
    assert geo.validate_bbox([-17.5, 20.5, -0.8, 36.2]) == (-17.5, 20.5, -0.8, 36.2)
    with pytest.raises(geo.ValidationError):
        geo.validate_bbox([-0.8, 20.5, -17.5, 36.2])
    with pytest.raises(geo.ValidationError):
        geo.validate_bbox([-200, 0, 0, 10])


def test_feature_collection_validation():
    fc = {
        "type": "FeatureCollection",
        "features": [
            {"type": "Feature", "properties": {}, "geometry": {"type": "Point", "coordinates": [-6.5, 30.0]}}
        ],
    }
    geo.validate_feature_collection(fc, ("Point",))
    with pytest.raises(geo.ValidationError):
        geo.validate_feature_collection(fc, ("Polygon",))
    with pytest.raises(geo.ValidationError):
        geo.validate_feature_collection({"type": "Feature"})


def test_crs_validation():
    assert geo.validate_crs("EPSG:32629") == "EPSG:32629"
    with pytest.raises(geo.ValidationError):
        geo.validate_crs("not-a-crs")


def test_raster_quality_reports_invalid_fraction():
    a = np.array([[1.0, np.nan], [0.5, 5.0]])
    q = geo.raster_quality(a, valid_range=(0, 1))
    assert q["missing_fraction"] == 0.25
    assert q["out_of_range_fraction"] == 0.25
    assert q["quality"] == "degraded"


def test_series_validation():
    idx = pd.date_range("2020-01-01", periods=4, freq="MS")
    r = timeseries.validate_series(pd.Series([1.0, 2.0, 3.0, np.nan], index=idx), "PRECIP_MM")
    assert r["missing_fraction"] == pytest.approx(0.25)
    with pytest.raises(geo.ValidationError, match="plausible range"):
        timeseries.validate_series(pd.Series([1.0, 2.0, -5.0, 1.0], index=idx), "PRECIP_MM")
    with pytest.raises(geo.ValidationError, match="sorted"):
        timeseries.validate_series(pd.Series([1.0, 2.0], index=idx[:2][::-1]), "PRECIP_MM")
    with pytest.raises(geo.ValidationError, match="missing"):
        timeseries.validate_series(pd.Series([np.nan, np.nan, np.nan, 1.0], index=idx), "PRECIP_MM")
