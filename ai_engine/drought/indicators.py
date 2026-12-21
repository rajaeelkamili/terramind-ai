"""Drought indicators.

SPI — Standardized Precipitation Index (McKee et al., 1993; WMO-No. 1090, 2012)
  * k-month accumulated precipitation, fitted per calendar month with a two-parameter gamma
    distribution on a fixed reference period (default 1991–2020), mixed with the probability of zero
  * transformed to a standard normal deviate. SPI ≤ -1 moderately dry, ≤ -1.5 severely, ≤ -2 extremely.
  * Limitations: needs ≥ 30 years for a stable fit; in hyper-arid regions with many zero months the
    distribution is degenerate and SPI is unreliable — we flag those months instead of reporting a value.

Temperature anomaly — departure of monthly mean temperature from the reference-period monthly mean.

VCI — Vegetation Condition Index (Kogan, 1995): 100·(NDVI − NDVImin)/(NDVImax − NDVImin) over the
  available years for the same phenological window. With < 10 years the range is unstable — reported.
"""

from __future__ import annotations

import numpy as np
import pandas as pd
from scipy import stats

SPI_CLASSES = [
    (-np.inf, -2.0, "extremely dry"),
    (-2.0, -1.5, "severely dry"),
    (-1.5, -1.0, "moderately dry"),
    (-1.0, 1.0, "near normal"),
    (1.0, 1.5, "moderately wet"),
    (1.5, 2.0, "very wet"),
    (2.0, np.inf, "extremely wet"),
]


def classify_spi(v: float | None) -> str | None:
    if v is None or not np.isfinite(v):
        return None
    return next(lbl for lo, hi, lbl in SPI_CLASSES if lo < v <= hi)


def spi(
    monthly_precip: pd.Series, scale: int = 3, ref=(1991, 2020), max_zero_frac: float = 0.6
) -> pd.DataFrame:
    """Return DataFrame [accum, spi, reliable] indexed by month."""
    s = monthly_precip.sort_index().astype(float)
    acc = s.rolling(scale, min_periods=scale).sum()
    out = pd.DataFrame({"accum": acc, "spi": np.nan, "reliable": False}, index=s.index)
    ref_mask = (acc.index.year >= ref[0]) & (acc.index.year <= ref[1])
    for m in range(1, 13):
        sel = acc.index.month == m
        ref_vals = acc[sel & ref_mask].dropna()
        if len(ref_vals) < 20:
            continue
        q = float((ref_vals <= 0).mean())
        pos = ref_vals[ref_vals > 0]
        if q > max_zero_frac or len(pos) < 10:
            continue  # degenerate distribution — leave NaN, unreliable
        a, loc, b = stats.gamma.fit(pos, floc=0)
        vals = acc[sel]
        cdf = q + (1 - q) * stats.gamma.cdf(vals.clip(lower=0), a, loc=loc, scale=b)
        cdf = np.where(vals <= 0, q / 2 if q > 0 else 1e-6, cdf)  # zero-precipitation months
        z = stats.norm.ppf(np.clip(cdf, 1e-6, 1 - 1e-6))
        out.loc[sel, "spi"] = z
        out.loc[sel, "reliable"] = vals.notna().to_numpy()
    out.loc[out.accum.isna(), "reliable"] = False
    return out


def temperature_anomaly(monthly_t: pd.Series, ref=(1991, 2020)) -> pd.Series:
    s = monthly_t.sort_index()
    clim = (
        s[(s.index.year >= ref[0]) & (s.index.year <= ref[1])]
        .groupby(s.index.month[(s.index.year >= ref[0]) & (s.index.year <= ref[1])])
        .mean()
    )
    return s - clim.reindex(s.index.month).to_numpy()


def vci(ndvi_by_year: dict[int, np.ndarray]) -> dict[int, np.ndarray]:
    st = np.stack(list(ndvi_by_year.values()))
    with np.errstate(all="ignore"):
        lo, hi = np.nanmin(st, 0), np.nanmax(st, 0)
        rng = np.where(hi - lo > 0.02, hi - lo, np.nan)  # avoid amplifying noise on bare soil
        return {y: (100 * (v - lo) / rng).astype("float32") for y, v in ndvi_by_year.items()}
