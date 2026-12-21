"""One-month-ahead regional precipitation forecasting benchmark.

Compares simple, honest baselines against a gradient-boosted lag model with a strict temporal
hold-out (train ≤ cutoff, test > cutoff; the model never sees future months). Monthly precipitation in
Morocco is dominated by seasonality and weather noise — we expect ML to beat climatology only
marginally, if at all, and we report whatever the hold-out shows.
"""

from __future__ import annotations

import numpy as np
import pandas as pd

from ..evaluation.metrics import forecast_metrics


def _features(s: pd.Series) -> pd.DataFrame:
    df = pd.DataFrame({"y": s})
    for lag in (1, 2, 3, 12):
        df[f"lag{lag}"] = s.shift(lag)
    df["roll3"] = s.shift(1).rolling(3).mean()
    df["month_sin"] = np.sin(2 * np.pi * s.index.month / 12)
    df["month_cos"] = np.cos(2 * np.pi * s.index.month / 12)
    return df


def benchmark(monthly: pd.DataFrame, test_months: int = 36) -> dict:
    """monthly: columns [time, region_id, PRECIP_MM]. Pools regions for the ML model (region one-hot)."""
    from xgboost import XGBRegressor

    monthly = monthly.copy()
    monthly["time"] = pd.to_datetime(monthly["time"])
    cutoff = monthly.time.max() - pd.DateOffset(months=test_months)
    rows = []
    for rid, g in monthly.groupby("region_id"):
        s = g.set_index("time")["PRECIP_MM"].asfreq("MS")
        f = _features(s)
        train = f[f.index <= cutoff]
        clim = train.groupby(train.index.month)["y"].mean()
        f["climatology"] = clim.reindex(f.index.month).to_numpy()
        f["seasonal_naive"] = f["lag12"]
        f["persistence"] = f["lag1"]
        f["region_id"] = rid
        rows.append(f)
    df = pd.concat(rows).dropna(subset=["lag12", "roll3", "y"])
    X = pd.get_dummies(
        df[["lag1", "lag2", "lag3", "lag12", "roll3", "month_sin", "month_cos", "climatology", "region_id"]],
        columns=["region_id"],
        dtype=float,
    )
    tr, te = df.index <= cutoff, df.index > cutoff
    model = XGBRegressor(n_estimators=300, max_depth=3, learning_rate=0.05, subsample=0.8, random_state=0)
    model.fit(X[tr], df.y[tr])
    df["xgboost_lags"] = model.predict(X).clip(min=0)
    res = {
        name: forecast_metrics(df.y[te], df[name][te])
        for name in ("climatology", "seasonal_naive", "persistence", "xgboost_lags")
    }
    best = min(res, key=lambda k: res[k]["mae"])
    skill = {k: round(1 - v["mae"] / res["climatology"]["mae"], 4) for k, v in res.items()}
    return {
        "task": "1-month-ahead monthly precipitation per region (mm)",
        "split": {
            "train_until": str(cutoff.date()),
            "test_months": test_months,
            "test_until": str(df.index.max().date()),
        },
        "metrics": res,
        "mae_skill_vs_climatology": skill,
        "best_model": best,
        "interpretation": "Skill > 0 means better than the climatological mean of the same calendar month.",
    }
