"""Physical-plausibility checks for meteorological time series."""

from __future__ import annotations

import pandas as pd

from .geo import ValidationError

# Plausible physical ranges (generous; catches unit errors and fill values, not climate extremes)
RANGES = {
    "PRECTOTCORR": (0.0, 500.0),  # mm/day
    "PRECIP_MM": (0.0, 3000.0),  # mm/month
    "T2M": (-40.0, 60.0),
    "T2M_MAX": (-40.0, 65.0),
    "RH2M": (0.0, 100.0),
    "WS2M": (0.0, 60.0),
    "ALLSKY_SFC_SW_DWN": (0.0, 45.0),  # MJ/m²/day (POWER daily units)
}


def validate_series(s: pd.Series, name: str | None = None, max_missing: float = 0.5) -> dict:
    name = name or str(s.name)
    if s.empty:
        raise ValidationError(f"{name}: empty series")
    if not s.index.is_monotonic_increasing:
        raise ValidationError(f"{name}: timestamps are not sorted")
    if s.index.has_duplicates:
        raise ValidationError(f"{name}: duplicate timestamps")
    missing = float(s.isna().mean())
    if missing > max_missing:
        raise ValidationError(f"{name}: {missing:.0%} missing values exceeds {max_missing:.0%}")
    if name in RANGES:
        lo, hi = RANGES[name]
        bad = s.dropna()[(s.dropna() < lo) | (s.dropna() > hi)]
        if len(bad):
            raise ValidationError(f"{name}: {len(bad)} values outside plausible range [{lo}, {hi}]")
    return {"missing_fraction": round(missing, 4), "n": int(len(s))}
