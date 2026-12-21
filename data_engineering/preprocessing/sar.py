"""Sentinel-1 SAR preprocessing and the transparent water-detection baseline.

Open water is a specular reflector → very low backscatter. Converting linear γ0 to dB and applying
Otsu's threshold on the (bimodal) histogram is the standard transparent baseline for SAR flood mapping
(e.g. Martinis et al., 2009). Limitations: wind-roughened water, radar shadow in mountains, and very
dry sand (low backscatter in arid areas) cause false positives — these are reported, not hidden.
"""

from __future__ import annotations

import numpy as np
from scipy import ndimage


def to_db(linear: np.ndarray) -> np.ndarray:
    with np.errstate(divide="ignore", invalid="ignore"):
        db = 10 * np.log10(linear)
    db[~np.isfinite(db)] = np.nan
    return db.astype("float32")


def lee_filter(img: np.ndarray, size: int = 5) -> np.ndarray:
    """Basic Lee speckle filter (Lee, 1980)."""
    x = np.where(np.isfinite(img), img, np.nanmean(img))
    mean = ndimage.uniform_filter(x, size)
    sq = ndimage.uniform_filter(x * x, size)
    var = np.maximum(sq - mean * mean, 0)
    noise = np.nanmean(var)
    w = var / (var + noise + 1e-12)
    out = mean + w * (x - mean)
    out[~np.isfinite(img)] = np.nan
    return out.astype("float32")


def otsu_threshold(values: np.ndarray, bins: int = 256) -> float:
    v = values[np.isfinite(values)]
    if v.size < 100:
        raise ValueError("not enough valid pixels for Otsu thresholding")
    hist, edges = np.histogram(v, bins=bins)
    centers = (edges[:-1] + edges[1:]) / 2
    w0 = np.cumsum(hist)
    w1 = w0[-1] - w0
    m0 = np.cumsum(hist * centers) / np.maximum(w0, 1)
    m1 = (np.sum(hist * centers) - np.cumsum(hist * centers)) / np.maximum(w1, 1)
    between = w0 * w1 * (m0 - m1) ** 2
    return float(centers[np.argmax(between)])


def water_mask_from_db(
    db: np.ndarray, threshold: float | None = None, min_pixels: int = 4
) -> tuple[np.ndarray, float]:
    t = otsu_threshold(db) if threshold is None else threshold
    water = np.isfinite(db) & (db < t)
    lab, n = ndimage.label(water)
    if n:
        sizes = ndimage.sum(water, lab, range(1, n + 1))
        keep = np.isin(lab, np.nonzero(sizes >= min_pixels)[0] + 1)
        water = water & keep
    out = water.astype("float32")
    out[~np.isfinite(db)] = np.nan
    return out, t
