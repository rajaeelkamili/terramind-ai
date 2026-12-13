"""Fire-weather indicator and FIRMS observation statistics.

Hot-Dry-Windy Index (HDW; Srock et al., 2018, Atmosphere 9:279) = VPD [hPa] × wind speed [m/s].
The original uses the maximum over the lowest 500 hPa of the atmosphere at sub-daily resolution; we
compute a **surface, daily proxy** from NASA POWER daily T2M_MAX, RH2M (daily mean) and WS2M. This is
a weather-conditions indicator, not a fire prediction and not a calibrated fire danger rating.
"""

from __future__ import annotations

import numpy as np
import pandas as pd


def saturation_vapour_pressure_hpa(t_c):
    return 6.112 * np.exp(17.67 * t_c / (t_c + 243.5))  # Bolton (1980)


def hdw_proxy(df: pd.DataFrame) -> pd.Series:
    es = saturation_vapour_pressure_hpa(df["T2M_MAX"])
    vpd = es * (1 - df["RH2M"].clip(0, 100) / 100)
    return (vpd * df["WS2M"]).rename("HDW_proxy")


def firms_summary(features: list[dict]) -> dict:
    if not features:
        return {"detections": 0, "by_region": {}, "by_sensor": {}, "by_day": {}}
    df = pd.DataFrame([f["properties"] for f in features])
    df["day"] = df.acq_datetime.str[:10]
    return {
        "detections": int(len(df)),
        "by_region": df.region_id.value_counts().to_dict(),
        "by_sensor": df.sensor.value_counts().to_dict(),
        "by_day": df.day.value_counts().sort_index().to_dict(),
        "frp_total_mw": round(float(pd.to_numeric(df.frp, errors="coerce").sum()), 1),
        "first": df.acq_datetime.min(),
        "last": df.acq_datetime.max(),
    }
