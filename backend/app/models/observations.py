from datetime import datetime

from sqlalchemy import JSON, DateTime, Float, ForeignKey, Integer, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from ..database.session import Base


class SatelliteObservation(Base):
    """Metadata of one satellite scene used by the platform (pixels stay in object storage / COGs)."""

    __tablename__ = "satellite_observations"
    id: Mapped[str] = mapped_column(String(160), primary_key=True)  # STAC item id
    collection: Mapped[str] = mapped_column(String(64), index=True)
    acquired_at: Mapped[str] = mapped_column(String(40))
    cloud_cover: Mapped[float | None] = mapped_column(Float, nullable=True)
    dataset_id: Mapped[str | None] = mapped_column(
        ForeignKey("datasets.id", ondelete="SET NULL"), nullable=True
    )
    properties: Mapped[dict] = mapped_column(JSON, default=dict)


class MeteorologicalObservation(Base):
    __tablename__ = "meteorological_observations"
    __table_args__ = (UniqueConstraint("region_id", "time", "variable", "resolution"),)
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    region_id: Mapped[str] = mapped_column(ForeignKey("regions.id", ondelete="CASCADE"), index=True)
    time: Mapped[datetime] = mapped_column(DateTime, index=True)
    resolution: Mapped[str] = mapped_column(String(8))  # daily | monthly
    variable: Mapped[str] = mapped_column(String(32))
    value: Mapped[float | None] = mapped_column(Float, nullable=True)
    unit: Mapped[str] = mapped_column(String(16))
    dataset_id: Mapped[str] = mapped_column(ForeignKey("datasets.id", ondelete="CASCADE"))


class EnvironmentalIndicator(Base):
    """Derived indicator values (SPI, temperature anomaly, HDW...) per region and time."""

    __tablename__ = "environmental_indicators"
    __table_args__ = (UniqueConstraint("region_id", "time", "indicator"),)
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    region_id: Mapped[str] = mapped_column(ForeignKey("regions.id", ondelete="CASCADE"), index=True)
    time: Mapped[datetime] = mapped_column(DateTime, index=True)
    indicator: Mapped[str] = mapped_column(String(32), index=True)
    value: Mapped[float | None] = mapped_column(Float, nullable=True)
    origin: Mapped[str] = mapped_column(String(16), default="derived")
    method: Mapped[str] = mapped_column(String(255), default="")
