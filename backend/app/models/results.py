from sqlalchemy import JSON, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from ..database.session import Base
from ._mixins import Timestamped


class RiskResult(Timestamped, Base):
    """A risk/indicator result attached to a region or study area, with its evidence chain."""

    __tablename__ = "risk_results"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    domain: Mapped[str] = mapped_column(String(32), index=True)
    result_type: Mapped[str] = mapped_column(String(48))  # observation|indicator|susceptibility|forecast
    origin: Mapped[str] = mapped_column(String(16))
    region_id: Mapped[str | None] = mapped_column(
        ForeignKey("regions.id", ondelete="CASCADE"), nullable=True, index=True
    )
    area_key: Mapped[str | None] = mapped_column(String(64), nullable=True)
    period: Mapped[str] = mapped_column(String(64), default="")
    summary: Mapped[dict] = mapped_column(JSON, default=dict)
    model_version_id: Mapped[str | None] = mapped_column(
        ForeignKey("model_versions.id", ondelete="SET NULL"), nullable=True
    )
    source_datasets: Mapped[list] = mapped_column(JSON, default=list)
    artifact_path: Mapped[str | None] = mapped_column(String(500), nullable=True)


class Report(Timestamped, Base):
    __tablename__ = "reports"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    title: Mapped[str] = mapped_column(String(255))
    scope: Mapped[str] = mapped_column(String(32))  # region|flood_area|national
    scope_id: Mapped[str] = mapped_column(String(120))
    content: Mapped[dict] = mapped_column(JSON)
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    notes: Mapped[str] = mapped_column(Text, default="")
