"""Connectors whose full use requires an account or manual download.

They are implemented to the point the platform can honestly report their status. When credentials
are absent, ``status()`` returns ``credentials_required`` and the pipelines fall back to the open
sources above (documented in docs/datasets/README.md).
"""

from __future__ import annotations

import os
from datetime import date

import numpy as np

from .base import BaseConnector, ConnectorError, ConnectorInfo, CredentialsRequired


class CopernicusDataSpaceConnector(BaseConnector):
    info = ConnectorInfo(
        key="cdse",
        name="Copernicus Data Space Ecosystem",
        provider="European Commission / ESA",
        homepage="https://dataspace.copernicus.eu/",
        description="Authoritative Sentinel-1 GRD/SLC, Sentinel-2 L1C/L2A, Sentinel-3/5P archive (OData + STAC).",
        license="Copernicus Sentinel data licence (free, full and open)",
        auth="CDSE_USERNAME,CDSE_PASSWORD",
        spatial_resolution="10 m – 1 km depending on mission",
        temporal_coverage="2014–present",
        geographic_coverage="Global",
        modalities=("satellite",),
        rate_limit_per_sec=1.0,
    )
    TOKEN_URL = "https://identity.dataspace.copernicus.eu/auth/realms/CDSE/protocol/openid-connect/token"  # noqa: S105 — URL, not a secret
    STAC_URL = "https://stac.dataspace.copernicus.eu/v1"

    def access_token(self) -> str:
        self.require_credentials()
        self._limiter.wait()
        resp = self._client.post(
            self.TOKEN_URL,
            data={
                "client_id": "cdse-public",
                "grant_type": "password",
                "username": os.environ["CDSE_USERNAME"],
                "password": os.environ["CDSE_PASSWORD"],
            },
        )
        if resp.status_code != 200:
            raise ConnectorError("CDSE authentication failed — check CDSE_USERNAME / CDSE_PASSWORD")
        return resp.json()["access_token"]


class ChirpsConnector(BaseConnector):
    """CHIRPS monthly precipitation (0.05°) from the UCSB Climate Hazards Center.

    Files are global GeoTIFFs (0.05°, 60°S–60°N); a Morocco window is read per month over HTTP range
    requests. CHIRPS v2.0 monthly GeoTIFFs were withdrawn from the server; v3.0 is used.
    """

    info = ConnectorInfo(
        key="chirps",
        name="CHIRPS v3.0 precipitation",
        provider="UCSB Climate Hazards Center",
        homepage="https://www.chc.ucsb.edu/data/chirps",
        description="Quasi-global satellite + station blended precipitation, 0.05°, 1981–present.",
        license="Public domain — cite the Climate Hazards Center (CHIRPS v3.0)",
        auth="none",
        spatial_resolution="0.05° (~5.5 km)",
        temporal_coverage="1981–present (monthly, ~3 week latency)",
        geographic_coverage="60°S–60°N",
        modalities=("meteorological",),
        rate_limit_per_sec=0.5,
    )
    MONTHLY_URL = (
        "https://data.chc.ucsb.edu/products/CHIRPS/v3.0/monthly/global/tifs/chirps-v3.0.{y}.{m:02d}.tif"
    )

    def monthly_window(
        self, month: date, bbox: tuple[float, float, float, float]
    ) -> tuple[np.ndarray, tuple]:
        import rasterio
        from rasterio.windows import from_bounds

        from ..geospatial.raster import GDAL_ENV

        url = "/vsicurl/" + self.MONTHLY_URL.format(y=month.year, m=month.month)
        with rasterio.Env(**GDAL_ENV), rasterio.open(url) as src:
            win = from_bounds(*bbox, transform=src.transform).round_offsets().round_lengths()
            arr = src.read(1, window=win).astype("float32")
            arr[arr < 0] = np.nan
            return arr, tuple(rasterio.windows.transform(win, src.transform))


class MoroccoGeoHubConnector(BaseConnector):
    """Morocco GeoHub — national open geospatial portal (ArcGIS Hub). Layers are curated by the portal
    and change over time; the platform imports layers that an operator selects and downloads as GeoJSON.
    """

    info = ConnectorInfo(
        key="morocco_geohub",
        name="Morocco GeoHub",
        provider="Morocco GeoHub community portal",
        homepage="https://moroccogeohub.org/",
        description="National thematic layers (hydrography, administrative, infrastructure). Manual layer selection.",
        license="Per-layer licence as published on the portal",
        auth="none",
        spatial_resolution="Vector, per layer",
        temporal_coverage="Per layer",
        geographic_coverage="Morocco",
        modalities=("geographic",),
        rate_limit_per_sec=0.5,
    )

    def fetch_layer(self, geojson_url: str) -> dict:
        if not geojson_url.startswith("https://"):
            raise ConnectorError("Only HTTPS GeoJSON layer URLs are accepted")
        return self.get_json(geojson_url)


def connector_status() -> list[dict]:
    """Status of every connector for the Data Sources page."""
    from .firms import FirmsConnector
    from .geoboundaries import GeoBoundariesConnector
    from .nasa_power import NasaPowerConnector
    from .stac import EarthSearchConnector, PlanetaryComputerConnector

    out = []
    for cls in (
        NasaPowerConnector,
        EarthSearchConnector,
        PlanetaryComputerConnector,
        FirmsConnector,
        GeoBoundariesConnector,
        ChirpsConnector,
        CopernicusDataSpaceConnector,
        MoroccoGeoHubConnector,
    ):
        d = cls.info.to_dict()
        if cls is FirmsConnector:
            d["notes"] = "Public 24h/7d feeds active. Historical archive " + (
                "enabled (FIRMS_MAP_KEY set)." if FirmsConnector.has_map_key() else "requires FIRMS_MAP_KEY."
            )
        if cls is MoroccoGeoHubConnector:
            d["notes"] = "Layer import is operator-driven (select a layer's GeoJSON URL)."
        out.append(d)
    return out


__all__ = [
    "CopernicusDataSpaceConnector",
    "ChirpsConnector",
    "MoroccoGeoHubConnector",
    "CredentialsRequired",
    "connector_status",
]
