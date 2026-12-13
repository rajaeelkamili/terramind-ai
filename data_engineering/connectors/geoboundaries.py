"""geoBoundaries — open administrative boundaries (https://www.geoboundaries.org)."""

from __future__ import annotations

from typing import Any

from ..validation.geo import validate_feature_collection
from .base import BaseConnector, ConnectorError, ConnectorInfo


class GeoBoundariesConnector(BaseConnector):
    info = ConnectorInfo(
        key="geoboundaries",
        name="geoBoundaries (gbOpen)",
        provider="William & Mary geoLab",
        homepage="https://www.geoboundaries.org/",
        description="Open-licence administrative boundaries. Used for region selection and aggregation.",
        license="Per-boundary (ODbL-1.0 for MAR ADM1, derived from OpenStreetMap)",
        auth="none",
        spatial_resolution="Vector (simplified geometry)",
        temporal_coverage="Boundary year as stated by source",
        geographic_coverage="Global",
        modalities=("geographic",),
        rate_limit_per_sec=1.0,
    )
    API = "https://www.geoboundaries.org/api/current/gbOpen/{iso}/{level}/"

    def metadata(self, iso: str = "MAR", level: str = "ADM1") -> dict[str, Any]:
        meta = self.get_json(self.API.format(iso=iso, level=level))
        if not isinstance(meta, dict) or "gjDownloadURL" not in meta:
            raise ConnectorError("geoBoundaries metadata response is missing download URLs")
        return meta

    def fetch(self, iso: str = "MAR", level: str = "ADM1", simplified: bool = True) -> tuple[dict, dict]:
        meta = self.metadata(iso, level)
        url = meta.get("simplifiedGeometryGeoJSON") if simplified else meta["gjDownloadURL"]
        fc = self.get_json(url)
        validate_feature_collection(fc, expected_geom=("Polygon", "MultiPolygon"))
        return fc, meta
