"""Sentinel-2 L2A preprocessing: cloud masking with the Scene Classification Layer, spectral indices.

SCL classes (ESA L2A product spec): 0 no data, 1 saturated/defective, 2 dark area, 3 cloud shadow,
4 vegetation, 5 bare soil, 6 water, 7 unclassified, 8 cloud medium prob., 9 cloud high prob.,
10 thin cirrus, 11 snow/ice.
"""

from __future__ import annotations

import numpy as np

SCL_INVALID = (0, 1, 3, 8, 9, 10)


def scl_valid_mask(scl: np.ndarray) -> np.ndarray:
    m = np.isfinite(scl)
    s = np.nan_to_num(scl, nan=0).round().astype(int)
    return m & ~np.isin(s, SCL_INVALID)


def normalized_difference(a: np.ndarray, b: np.ndarray) -> np.ndarray:
    with np.errstate(invalid="ignore", divide="ignore"):
        nd = (a - b) / (a + b)
    nd[~np.isfinite(nd)] = np.nan
    return np.clip(nd, -1, 1).astype("float32")


def ndvi(red, nir):
    """Normalized Difference Vegetation Index (Rouse et al., 1974)."""
    return normalized_difference(nir, red)


def ndwi(green, nir):
    """McFeeters (1996) NDWI — open water > 0."""
    return normalized_difference(green, nir)


def mndwi(green, swir16):
    """Modified NDWI (Xu, 2006) — better separates water from built-up / bright soil."""
    return normalized_difference(green, swir16)


def apply_mask(arr: np.ndarray, valid: np.ndarray) -> np.ndarray:
    out = arr.astype("float32").copy()
    out[~valid] = np.nan
    return out
