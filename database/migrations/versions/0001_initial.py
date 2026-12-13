"""Initial schema: all platform tables, plus PostGIS geometry columns, sync triggers and spatial indexes.

Revision ID: 0001_initial
Revises:
Create Date: 2026-12-13
"""

from alembic import op

from app import models  # noqa: F401
from app.database.session import Base

revision = "0001_initial"
down_revision = None
branch_labels = None
depends_on = None

_GEOM_TABLES = ("regions", "geographic_features")


def upgrade() -> None:
    bind = op.get_bind()
    postgres = bind.dialect.name == "postgresql"
    if postgres:
        op.execute("CREATE EXTENSION IF NOT EXISTS postgis")
    # Table definitions live in one place (the ORM models) to avoid drift; later revisions use explicit ops.
    Base.metadata.create_all(bind)
    if not postgres:
        return
    op.execute(
        """
        CREATE OR REPLACE FUNCTION tm_sync_geom() RETURNS trigger AS $$
        BEGIN
          NEW.geom := ST_Multi(ST_SetSRID(ST_GeomFromGeoJSON(NEW.geojson::text), 4326));
          RETURN NEW;
        END $$ LANGUAGE plpgsql;
        """
    )
    for t in _GEOM_TABLES:
        op.execute(f"ALTER TABLE {t} ADD COLUMN IF NOT EXISTS geom geometry(MultiPolygon, 4326)")
        op.execute(f"CREATE INDEX IF NOT EXISTS ix_{t}_geom ON {t} USING GIST (geom)")
        op.execute(f"DROP TRIGGER IF EXISTS trg_{t}_geom ON {t}")
        op.execute(f"CREATE TRIGGER trg_{t}_geom BEFORE INSERT OR UPDATE OF geojson ON {t} FOR EACH ROW EXECUTE FUNCTION tm_sync_geom()")
    # geographic_features may hold points/lines too: relax its type
    op.execute("ALTER TABLE geographic_features ALTER COLUMN geom TYPE geometry(Geometry, 4326)")
    op.execute(
        """
        CREATE OR REPLACE FUNCTION tm_sync_geom_any() RETURNS trigger AS $$
        BEGIN NEW.geom := ST_SetSRID(ST_GeomFromGeoJSON(NEW.geojson::text), 4326); RETURN NEW; END $$ LANGUAGE plpgsql;
        """
    )
    op.execute("DROP TRIGGER IF EXISTS trg_geographic_features_geom ON geographic_features")
    op.execute("CREATE TRIGGER trg_geographic_features_geom BEFORE INSERT OR UPDATE OF geojson ON geographic_features FOR EACH ROW EXECUTE FUNCTION tm_sync_geom_any()")


def downgrade() -> None:
    bind = op.get_bind()
    Base.metadata.drop_all(bind)
    if bind.dialect.name == "postgresql":
        op.execute("DROP FUNCTION IF EXISTS tm_sync_geom() CASCADE")
        op.execute("DROP FUNCTION IF EXISTS tm_sync_geom_any() CASCADE")
