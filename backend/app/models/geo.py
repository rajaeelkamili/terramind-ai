from sqlalchemy import JSON, Float, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from ..database.session import Base
from ._mixins import Timestamped


class Region(Timestamped, Base):
    """Administrative region. ``geojson`` is the source geometry; PostGIS ``geom`` is added by migration."""

    __tablename__ = "regions"
    id: Mapped[str] = mapped_column(String(80), primary_key=True)
    name: Mapped[str] = mapped_column(String(255))
    level: Mapped[str] = mapped_column(String(16), default="ADM1")
    country_iso: Mapped[str] = mapped_column(String(3), default="MAR")
    geojson: Mapped[dict] = mapped_column(JSON)
    centroid_lon: Mapped[float] = mapped_column(Float)
    centroid_lat: Mapped[float] = mapped_column(Float)
    bbox: Mapped[list] = mapped_column(JSON)
    source_dataset_id: Mapped[str | None] = mapped_column(String(120), nullable=True)


class GeographicFeature(Timestamped, Base):
    """Generic vector feature (e.g. study-area outlines, imported GeoHub layers)."""

    __tablename__ = "geographic_features"
    id: Mapped[str] = mapped_column(String(120), primary_key=True)
    kind: Mapped[str] = mapped_column(String(64), index=True)
    name: Mapped[str] = mapped_column(String(255))
    geojson: Mapped[dict] = mapped_column(JSON)
    properties: Mapped[dict] = mapped_column(JSON, default=dict)
    source_dataset_id: Mapped[str | None] = mapped_column(String(120), nullable=True)
    description: Mapped[str] = mapped_column(Text, default="")
