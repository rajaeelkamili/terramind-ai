"""NASA POWER — reanalysis/satellite-derived meteorology (https://power.larc.nasa.gov).

Values come from MERRA-2 (meteorology) and CERES/GEWEX (radiation) at ~0.5° x 0.625°.
They are *modelled reanalysis products*, labelled ``observed`` in the catalog only in the sense of
"published by the source as historical values", with that caveat recorded in ``notes``.
"""

from __future__ import annotations

import calendar
from datetime import date

import pandas as pd

from ..validation.timeseries import validate_series
from .base import BaseConnector, ConnectorError, ConnectorInfo

DAILY_PARAMS = ("PRECTOTCORR", "T2M", "T2M_MAX", "RH2M", "WS2M", "ALLSKY_SFC_SW_DWN")
MONTHLY_PARAMS = ("PRECTOTCORR", "T2M")


class NasaPowerConnector(BaseConnector):
    info = ConnectorInfo(
        key="nasa_power",
        name="NASA POWER",
        provider="NASA Langley Research Center",
        homepage="https://power.larc.nasa.gov/",
        description="Daily and monthly meteorology (precipitation, temperature, humidity, wind, radiation).",
        license="Public domain (NASA open data); cite NASA POWER Project",
        auth="none",
        spatial_resolution="0.5° x 0.625° (MERRA-2); 1° (radiation)",
        temporal_coverage="1981–present (daily), with ~2–3 day latency for meteorology",
        geographic_coverage="Global",
        modalities=("meteorological",),
        rate_limit_per_sec=1.0,
    )
    BASE = "https://power.larc.nasa.gov/api/temporal/{res}/point"
    FILL = -999.0

    def _params(self, params, lon, lat, start, end):
        return {
            "parameters": ",".join(params),
            "community": "AG",
            "longitude": round(lon, 4),
            "latitude": round(lat, 4),
            "start": start,
            "end": end,
            "format": "JSON",
        }

    def daily(self, lon: float, lat: float, start: date, end: date, params=DAILY_PARAMS) -> pd.DataFrame:
        js = self.get_json(
            self.BASE.format(res="daily"),
            params=self._params(params, lon, lat, start.strftime("%Y%m%d"), end.strftime("%Y%m%d")),
        )
        try:
            block = js["properties"]["parameter"]
        except (KeyError, TypeError) as exc:
            raise ConnectorError(
                f"NASA POWER response malformed: {js.get('messages') if isinstance(js, dict) else ''}"
            ) from exc
        df = pd.DataFrame(block)
        df.index = pd.to_datetime(df.index, format="%Y%m%d")
        df = df.replace(self.FILL, float("nan")).sort_index()
        for col in df.columns:
            validate_series(df[col], name=col)
        return df

    def monthly(
        self, lon: float, lat: float, start_year: int, end_year: int, params=MONTHLY_PARAMS
    ) -> pd.DataFrame:
        """Monthly means. PRECTOTCORR is returned by POWER as mm/day; we add ``PRECIP_MM`` = monthly total."""
        js = self.get_json(
            self.BASE.format(res="monthly"),
            params=self._params(params, lon, lat, str(start_year), str(end_year)),
        )
        try:
            block = js["properties"]["parameter"]
        except (KeyError, TypeError) as exc:
            raise ConnectorError("NASA POWER monthly response malformed") from exc
        df = pd.DataFrame(block)
        df = df[[not k.endswith("13") for k in df.index]]  # drop the annual "month 13" aggregate
        df.index = pd.to_datetime(df.index, format="%Y%m")
        df = df.replace(self.FILL, float("nan")).sort_index()
        if "PRECTOTCORR" in df:
            days = [calendar.monthrange(t.year, t.month)[1] for t in df.index]
            df["PRECIP_MM"] = df["PRECTOTCORR"] * days
        return df
