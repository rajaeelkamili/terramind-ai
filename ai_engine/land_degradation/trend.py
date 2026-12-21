"""Vegetation trend analysis for land-degradation screening.

Per pixel, on annual NDVI composites taken in the *same phenological window* each year:
  * Theil–Sen slope (robust to outliers)
  * Mann–Kendall test (non-parametric monotonic trend), two-sided p-value, no tie/autocorrelation correction

A pixel is flagged ``persistent_decline`` only if: MK p < 0.05 AND slope ≤ -0.005 NDVI/yr AND the mean of
the last three years is below the mean of the first three. This is a *screening* signal, not a
diagnosis of desertification: crop rotation, fallowing, irrigation changes, drought years at the end
of the series, fire, urban expansion and image-quality artefacts can all produce the same signal.
"""

from __future__ import annotations

from itertools import combinations

import numpy as np
from scipy.stats import norm


def theil_sen_mk(stack: np.ndarray, years: np.ndarray) -> dict[str, np.ndarray]:
    n = stack.shape[0]
    pairs = list(combinations(range(n), 2))
    slopes = np.stack([(stack[j] - stack[i]) / (years[j] - years[i]) for i, j in pairs])
    with np.errstate(all="ignore"):
        sen = np.nanmedian(slopes, axis=0)
    s = np.nansum(np.stack([np.sign(stack[j] - stack[i]) for i, j in pairs]), axis=0)
    n_valid = np.sum(np.isfinite(stack), axis=0)
    var = n_valid * (n_valid - 1) * (2 * n_valid + 5) / 18.0
    z = np.where(s > 0, (s - 1) / np.sqrt(var), np.where(s < 0, (s + 1) / np.sqrt(var), 0.0))
    p = 2 * (1 - norm.cdf(np.abs(z)))
    p[n_valid < 5] = np.nan
    sen[n_valid < 5] = np.nan
    return {
        "sen_slope": sen.astype("float32"),
        "mk_p": p.astype("float32"),
        "mk_z": z.astype("float32"),
        "n_years": n_valid.astype("float32"),
    }


def classify(
    stack: np.ndarray, res: dict[str, np.ndarray], p_max: float = 0.05, min_slope: float = 0.005
) -> np.ndarray:
    """0 = no significant trend, 1 = significant greening, -1 = persistent decline; NaN = insufficient data."""
    with np.errstate(all="ignore"):
        early = np.nanmean(stack[:3], 0)
        late = np.nanmean(stack[-3:], 0)
    sig = res["mk_p"] < p_max
    out = np.zeros(stack.shape[1:], dtype="float32")
    out[sig & (res["sen_slope"] >= min_slope) & (late > early)] = 1
    out[sig & (res["sen_slope"] <= -min_slope) & (late < early)] = -1
    out[~np.isfinite(res["sen_slope"])] = np.nan
    return out
