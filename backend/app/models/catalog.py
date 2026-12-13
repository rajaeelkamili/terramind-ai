from sqlalchemy import JSON, Boolean, ForeignKey, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from ..database.session import Base
from ._mixins import Timestamped


class DataSource(Timestamped, Base):
    __tablename__ = "data_sources"
    key: Mapped[str] = mapped_column(String(64), primary_key=True)
    name: Mapped[str] = mapped_column(String(255))
    provider: Mapped[str] = mapped_column(String(255))
    homepage: Mapped[str] = mapped_column(String(500))
    license: Mapped[str] = mapped_column(Text)
    auth: Mapped[str] = mapped_column(String(255))
    credentials_configured: Mapped[bool] = mapped_column(Boolean, default=False)
    meta: Mapped[dict] = mapped_column(JSON, default=dict)


class Dataset(Timestamped, Base):
    """Catalogued dataset with full provenance. Files live in file/object storage, not in the DB."""

    __tablename__ = "datasets"
    id: Mapped[str] = mapped_column(String(160), primary_key=True)
    name: Mapped[str] = mapped_column(String(255))
    domain: Mapped[str] = mapped_column(String(32), index=True)
    origin: Mapped[str] = mapped_column(String(16), index=True)  # observed|derived|model|synthetic
    source: Mapped[str] = mapped_column(String(255))
    source_url: Mapped[str] = mapped_column(String(500))
    source_key: Mapped[str | None] = mapped_column(ForeignKey("data_sources.key"), nullable=True)
    format: Mapped[str] = mapped_column(String(64))
    license: Mapped[str] = mapped_column(Text)
    acquired_at: Mapped[str] = mapped_column(String(40))
    observation_start: Mapped[str | None] = mapped_column(String(40), nullable=True)
    observation_end: Mapped[str | None] = mapped_column(String(40), nullable=True)
    bbox: Mapped[list | None] = mapped_column(JSON, nullable=True)
    spatial_resolution: Mapped[str] = mapped_column(String(160))
    crs: Mapped[str] = mapped_column(String(64), default="EPSG:4326")
    files: Mapped[list] = mapped_column(JSON, default=list)
    parents: Mapped[list] = mapped_column(JSON, default=list)
    processing: Mapped[list] = mapped_column(JSON, default=list)
    quality: Mapped[dict] = mapped_column(JSON, default=dict)
    status: Mapped[str] = mapped_column(String(32), default="ready")
    notes: Mapped[str] = mapped_column(Text, default="")
