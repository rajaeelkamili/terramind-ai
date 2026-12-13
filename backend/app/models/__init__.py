"""ORM models. Geometries are stored as GeoJSON (portable); on PostgreSQL the migration adds PostGIS
``geom`` columns maintained by triggers, with GiST indexes, used for spatial queries."""

from .audit import AuditLog
from .catalog import Dataset, DataSource
from .geo import GeographicFeature, Region
from .jobs import AnalysisJob
from .ml import ModelExperiment, ModelVersion
from .observations import EnvironmentalIndicator, MeteorologicalObservation, SatelliteObservation
from .results import Report, RiskResult
from .user import Role, User

__all__ = [
    "AnalysisJob",
    "AuditLog",
    "DataSource",
    "Dataset",
    "EnvironmentalIndicator",
    "GeographicFeature",
    "MeteorologicalObservation",
    "ModelExperiment",
    "ModelVersion",
    "Region",
    "Report",
    "RiskResult",
    "Role",
    "SatelliteObservation",
    "User",
]
