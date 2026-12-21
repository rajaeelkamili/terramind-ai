"""Validation of vector and raster inputs. Raises ValidationError with actionable messages."""

from __future__ import annotations

from typing import Any

import numpy as np


class ValidationError(ValueError):
    pass


def validate_bbox(bbox, *, lon_range=(-180, 180), lat_range=(-90, 90)) -> tuple[float, float, float, float]:
    if bbox is None or len(bbox) != 4:
        raise ValidationError("bbox must have 4 numbers: minx, miny, maxx, maxy")
    minx, miny, maxx, maxy = (float(v) for v in bbox)
    if not (lon_range[0] <= minx < maxx <= lon_range[1]):
        raise ValidationError(f"invalid longitude range {minx}..{maxx}")
    if not (lat_range[0] <= miny < maxy <= lat_range[1]):
        raise ValidationError(f"invalid latitude range {miny}..{maxy}")
    return minx, miny, maxx, maxy


def validate_feature_collection(fc: Any, expected_geom: tuple[str, ...] | None = None) -> None:
    if not isinstance(fc, dict) or fc.get("type") != "FeatureCollection":
        raise ValidationError("GeoJSON must be a FeatureCollection")
    feats = fc.get("features")
    if not isinstance(feats, list) or not feats:
        raise ValidationError("FeatureCollection has no features")
    for i, f in enumerate(feats):
        geom = (f or {}).get("geometry")
        if not geom or "type" not in geom or "coordinates" not in geom:
            raise ValidationError(f"feature {i} has no valid geometry")
        if expected_geom and geom["type"] not in expected_geom:
            raise ValidationError(f"feature {i} geometry {geom['type']} not in {expected_geom}")


def validate_crs(crs) -> str:
    """Return a normalised CRS string; refuse rasters without a CRS (never assume one silently)."""
    if crs is None:
        raise ValidationError("raster has no CRS — refusing to guess a coordinate reference system")
    from pyproj import CRS

    try:
        c = CRS.from_user_input(crs)
    except Exception as exc:  # pyproj raises its own CRSError
        raise ValidationError(f"unrecognised CRS: {crs}") from exc
    epsg = c.to_epsg()
    return f"EPSG:{epsg}" if epsg else c.to_wkt()


def raster_quality(arr: np.ndarray, valid_range: tuple[float, float] | None = None) -> dict[str, Any]:
    """Summary quality metrics recorded in provenance (fraction of missing / out-of-range pixels)."""
    a = np.asarray(arr, dtype="float64")
    total = a.size
    finite = np.isfinite(a)
    q: dict[str, Any] = {"pixels": int(total), "missing_fraction": round(1 - finite.sum() / max(total, 1), 4)}
    if valid_range is not None and finite.any():
        lo, hi = valid_range
        oor = ((a < lo) | (a > hi)) & finite
        q["out_of_range_fraction"] = round(oor.sum() / max(total, 1), 4)
    if finite.any():
        q.update(min=float(np.nanmin(a)), max=float(np.nanmax(a)), mean=float(np.nanmean(a)))
    q["quality"] = (
        "ok" if q["missing_fraction"] < 0.2 else ("degraded" if q["missing_fraction"] < 0.6 else "poor")
    )
    return q
