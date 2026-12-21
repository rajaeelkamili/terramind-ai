"""NASA FIRMS — satellite active-fire detections (https://firms.modaps.eosdis.nasa.gov).

Two access paths:

* **Public rolling files** (no key): global VIIRS/MODIS detections for the last 24 h / 7 days.
* **Area API** (``FIRMS_MAP_KEY``): country/area queries and the historical archive.

Detections are thermal anomalies observed by the satellite. They are *observations*, not predictions,
and a detection is not guaranteed to be a wildfire (industrial heat sources, gas flares, etc.).
"""

from __future__ import annotations

import io
import os

import pandas as pd

from .base import BaseConnector, ConnectorError, ConnectorInfo

MOROCCO_BBOX = (-17.2, 20.7, -0.9, 36.0)


class FirmsConnector(BaseConnector):
    info = ConnectorInfo(
        key="nasa_firms",
        name="NASA FIRMS active fires",
        provider="NASA LANCE / FIRMS",
        homepage="https://firms.modaps.eosdis.nasa.gov/",
        description="VIIRS (375 m) and MODIS (1 km) thermal anomaly / active fire detections.",
        license="NASA open data; acknowledge LANCE FIRMS",
        auth="none",  # public rolling files; archive needs FIRMS_MAP_KEY (checked separately)
        spatial_resolution="375 m (VIIRS), 1 km (MODIS)",
        temporal_coverage="Rolling 24h/7d public files; archive from 2000 with MAP_KEY",
        geographic_coverage="Global",
        modalities=("satellite", "historical"),
        rate_limit_per_sec=0.5,
    )
    PUBLIC = {
        "VIIRS_NOAA20": "https://firms.modaps.eosdis.nasa.gov/data/active_fire/noaa-20-viirs-c2/csv/J1_VIIRS_C2_Global_{w}.csv",
        "VIIRS_NOAA21": "https://firms.modaps.eosdis.nasa.gov/data/active_fire/noaa-21-viirs-c2/csv/J2_VIIRS_C2_Global_{w}.csv",
        "VIIRS_SNPP": "https://firms.modaps.eosdis.nasa.gov/data/active_fire/suomi-npp-viirs-c2/csv/SUOMI_VIIRS_C2_Global_{w}.csv",
        "MODIS": "https://firms.modaps.eosdis.nasa.gov/data/active_fire/modis-c6.1/csv/MODIS_C6_1_Global_{w}.csv",
    }
    AREA_API = "https://firms.modaps.eosdis.nasa.gov/api/area/csv/{key}/{source}/{bbox}/{days}/{date}"
    REQUIRED_COLS = {"latitude", "longitude", "acq_date", "acq_time"}

    @staticmethod
    def has_map_key() -> bool:
        return bool(os.environ.get("FIRMS_MAP_KEY"))

    def _parse(self, text: str, sensor: str) -> pd.DataFrame:
        df = pd.read_csv(io.StringIO(text))
        if not self.REQUIRED_COLS.issubset(df.columns):
            raise ConnectorError(f"FIRMS CSV missing columns: {self.REQUIRED_COLS - set(df.columns)}")
        df["sensor"] = sensor
        df["acq_datetime"] = pd.to_datetime(
            df["acq_date"] + " " + df["acq_time"].astype(int).astype(str).str.zfill(4),
            format="%Y-%m-%d %H%M",
            utc=True,
        )
        df = df[df.latitude.between(-90, 90) & df.longitude.between(-180, 180)]
        return df

    def recent(self, window: str = "7d", bbox=MOROCCO_BBOX) -> pd.DataFrame:
        if window not in ("24h", "48h", "7d"):
            raise ValueError("window must be 24h, 48h or 7d")
        frames, errors = [], []
        for sensor, tpl in self.PUBLIC.items():
            try:
                df = self._parse(self.get(tpl.format(w=window)).text, sensor)
            except (ConnectorError, ValueError) as exc:
                errors.append(f"{sensor}: {exc}")
                continue
            minx, miny, maxx, maxy = bbox
            frames.append(df[df.longitude.between(minx, maxx) & df.latitude.between(miny, maxy)])
        if not frames:
            raise ConnectorError("No FIRMS public feed available: " + "; ".join(errors))
        out = pd.concat(frames, ignore_index=True)
        out.attrs["errors"] = errors
        return out

    def archive(self, source: str, days: int, date: str, bbox=MOROCCO_BBOX) -> pd.DataFrame:
        if not self.has_map_key():
            from .base import CredentialsRequired

            raise CredentialsRequired(
                "FIRMS archive requires FIRMS_MAP_KEY (free): see docs/datasets/README.md"
            )
        url = self.AREA_API.format(
            key=os.environ["FIRMS_MAP_KEY"],
            source=source,
            bbox=",".join(map(str, bbox)),
            days=min(days, 10),
            date=date,
        )
        return self._parse(self.get(url).text, source)
