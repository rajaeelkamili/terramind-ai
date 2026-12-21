"""STAC connectors for openly accessible Cloud-Optimized GeoTIFF imagery.

* Element 84 **Earth Search** (AWS Open Data): Sentinel-2 L2A, Copernicus DEM GLO-30/90 — no auth.
* Microsoft **Planetary Computer**: Sentinel-1 RTC, ESA WorldCover — anonymous SAS-token signing.

Only metadata is downloaded here; pixels are streamed window-by-window by
:mod:`data_engineering.geospatial.raster` straight from the COGs (HTTP range requests).
"""

from __future__ import annotations

import time
from dataclasses import dataclass
from typing import Any

import httpx

from .base import BaseConnector, ConnectorError, ConnectorInfo


@dataclass
class StacItem:
    id: str
    collection: str
    datetime: str
    bbox: list[float]
    properties: dict[str, Any]
    assets: dict[str, str]  # asset key -> href (signed when required)
    asset_meta: dict[str, dict[str, Any]] | None = None  # raw asset dicts (raster:bands scale/offset, etc.)

    def scale_offset(self, key: str) -> tuple[float, float]:
        """Radiometric scale/offset *declared* by the catalogue (falls back to identity).

        The declared offset may already have been removed from the pixels: do not apply it to Sentinel-2
        without :func:`data_engineering.preprocessing.radiometry.resolve_boa_offset`.
        """
        bands = ((self.asset_meta or {}).get(key) or {}).get("raster:bands") or [{}]
        return float(bands[0].get("scale", 1.0)), float(bands[0].get("offset", 0.0))

    @property
    def cloud_cover(self) -> float | None:
        return self.properties.get("eo:cloud_cover")


class _StacBase(BaseConnector):
    SEARCH_URL = ""

    def _sign(self, href: str, collection: str) -> str:
        return href

    def search(
        self,
        collection: str,
        bbox: tuple[float, float, float, float],
        datetime_range: str,
        limit: int = 100,
        query: dict | None = None,
        max_pages: int = 5,
    ) -> list[StacItem]:
        body: dict[str, Any] = {
            "collections": [collection],
            "bbox": list(bbox),
            "datetime": datetime_range,
            "limit": limit,
        }
        if query:
            body["query"] = query
        items: list[StacItem] = []
        url, method = self.SEARCH_URL, "POST"
        for _ in range(max_pages):
            resp = None
            for attempt in range(self.max_retries):
                self._limiter.wait()
                try:
                    resp = self._client.post(url, json=body) if method == "POST" else self._client.get(url)
                except httpx.HTTPError:
                    resp = None
                if resp is not None and resp.status_code < 500 and resp.status_code != 429:
                    break
                time.sleep(2**attempt)
            if resp is None or resp.status_code >= 400:
                code = resp.status_code if resp is not None else "network error"
                raise ConnectorError(f"{self.info.name} search failed: HTTP {code}")
            js = resp.json()
            if js.get("type") != "FeatureCollection":
                raise ConnectorError(f"{self.info.name} returned a non-FeatureCollection response")
            for f in js.get("features", []):
                assets = {
                    k: self._sign(a["href"], collection)
                    for k, a in f.get("assets", {}).items()
                    if "href" in a
                }
                items.append(
                    StacItem(
                        f["id"],
                        f.get("collection", collection),
                        f["properties"].get("datetime", ""),
                        f.get("bbox", []),
                        f["properties"],
                        assets,
                        f.get("assets", {}),
                    )
                )
            nxt = next((link for link in js.get("links", []) if link.get("rel") == "next"), None)
            if not nxt:
                break
            url = nxt["href"]
            method = nxt.get("method", "GET").upper()
            if method == "POST":
                body = {**body, **nxt["body"]} if nxt.get("merge") else nxt.get("body", body)
        return items


class EarthSearchConnector(_StacBase):
    info = ConnectorInfo(
        key="earth_search",
        name="Earth Search (Sentinel-2 L2A, Copernicus DEM)",
        provider="Element 84 / AWS Open Data / ESA Copernicus",
        homepage="https://earth-search.aws.element84.com/v1",
        description="Sentinel-2 surface reflectance COGs with scene classification, and Copernicus DEM.",
        license="Copernicus Sentinel data: free, full and open (Copernicus licence); Copernicus DEM: free licence",
        auth="none",
        spatial_resolution="10–60 m (Sentinel-2); 30/90 m (DEM)",
        temporal_coverage="Sentinel-2 L2A 2017–present, 5-day revisit",
        geographic_coverage="Global land",
        modalities=("satellite", "geographic"),
        rate_limit_per_sec=2.0,
    )
    SEARCH_URL = "https://earth-search.aws.element84.com/v1/search"


class PlanetaryComputerConnector(_StacBase):
    info = ConnectorInfo(
        key="planetary_computer",
        name="Microsoft Planetary Computer (Sentinel-1 RTC, ESA WorldCover)",
        provider="Microsoft / ESA Copernicus",
        homepage="https://planetarycomputer.microsoft.com/",
        description="Sentinel-1 radiometrically terrain-corrected backscatter and ESA WorldCover land cover.",
        license="Copernicus Sentinel data licence; ESA WorldCover CC-BY 4.0",
        auth="none",
        spatial_resolution="10 m",
        temporal_coverage="Sentinel-1 RTC 2014–present; WorldCover 2020, 2021",
        geographic_coverage="Global land",
        modalities=("satellite", "geographic"),
        rate_limit_per_sec=2.0,
    )
    SEARCH_URL = "https://planetarycomputer.microsoft.com/api/stac/v1/search"
    TOKEN_URL = "https://planetarycomputer.microsoft.com/api/sas/v1/token/{collection}"  # noqa: S105 — URL, not a secret

    def __init__(self, *a, **kw) -> None:
        super().__init__(*a, **kw)
        self._tokens: dict[str, tuple[str, float]] = {}

    def _token(self, collection: str) -> str:
        tok = self._tokens.get(collection)
        if tok and tok[1] > time.time() + 300:
            return tok[0]
        js = self.get_json(self.TOKEN_URL.format(collection=collection))
        if "token" not in js:
            raise ConnectorError("Planetary Computer token endpoint returned no token")
        self._tokens[collection] = (js["token"], time.time() + 45 * 60)
        return js["token"]

    def _sign(self, href: str, collection: str) -> str:
        if ".blob.core.windows.net" not in href:
            return href
        return f"{href}{'&' if '?' in href else '?'}{self._token(collection)}"
