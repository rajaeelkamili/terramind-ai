"""National-scale ingestion: administrative regions, regional climate series, recent fire detections.

Outputs (under ``<data_dir>/regions/``):
  morocco_adm1.geojson     12 regions (geoBoundaries, simplified) with a stable ``region_id``
  climate_monthly.parquet  NASA POWER monthly precip/temperature, averaged over sample points per region
  climate_daily.parquet    NASA POWER daily meteorology for the last ~13 months (fire-weather inputs)
  firms_recent.geojson     NASA FIRMS detections (public 7-day feeds) inside Morocco, tagged by region
"""

from __future__ import annotations

import argparse
import json
import logging
import re
import unicodedata
from datetime import UTC, date, datetime, timedelta

import numpy as np
import pandas as pd
from shapely.geometry import Point, shape

from .. import data_dir
from ..connectors import FirmsConnector, GeoBoundariesConnector, NasaPowerConnector
from ..connectors.base import ConnectorError
from ..provenance import Catalog, DatasetRecord, ProcessingStep, utcnow_iso

log = logging.getLogger("terramind.pipeline.regional")


def slugify(s: str) -> str:
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")


def sample_points(geom, n: int = 4, seed: int = 7) -> list[tuple[float, float]]:
    """Representative point + up to n-1 random interior points (seeded → reproducible)."""
    pts = [geom.representative_point()]
    rng = np.random.default_rng(seed)
    minx, miny, maxx, maxy = geom.bounds
    tries = 0
    while len(pts) < n and tries < 500:
        p = Point(rng.uniform(minx, maxx), rng.uniform(miny, maxy))
        if geom.contains(p):
            pts.append(p)
        tries += 1
    return [(round(p.x, 3), round(p.y, 3)) for p in pts]


def ingest_regions() -> dict:
    out = data_dir() / "regions"
    out.mkdir(parents=True, exist_ok=True)
    with GeoBoundariesConnector() as gb:
        fc, meta = gb.fetch("MAR", "ADM1", simplified=True)
    for f in fc["features"]:
        p = f["properties"]
        name = p.get("shapeName", "unknown")
        g = shape(f["geometry"])
        p.update(
            region_id=slugify(name),
            name=name,
            area_km2=None,
            centroid=[round(g.centroid.x, 4), round(g.centroid.y, 4)],
            bbox=[round(v, 4) for v in g.bounds],
            sample_points=sample_points(g),
        )
    path = out / "morocco_adm1.geojson"
    path.write_text(json.dumps(fc), encoding="utf-8")
    Catalog().upsert(
        DatasetRecord(
            id="shared.regions.adm1",
            name="Morocco administrative regions (ADM1)",
            source=f"geoBoundaries gbOpen — {meta.get('boundarySource', '')}",
            source_url=meta.get("gjDownloadURL", GeoBoundariesConnector.info.homepage),
            origin="observed",
            domain="shared",
            format="GeoJSON",
            license=meta.get("boundaryLicense", "see source"),
            acquired_at=utcnow_iso(),
            observation_start=str(meta.get("boundaryYearRepresented", "")),
            observation_end=str(meta.get("boundaryYearRepresented", "")),
            bbox=list(_fc_bounds(fc)),
            spatial_resolution="Vector (simplified)",
            files=["regions/morocco_adm1.geojson"],
            processing=[
                ProcessingStep("simplified geometry from source"),
                ProcessingStep("slug region_id", {"n": len(fc["features"])}),
            ],
            quality={"features": len(fc["features"])},
            notes="Boundaries are reproduced as published by the source; they do not imply any position of the platform.",
        )
    )
    return {"regions": len(fc["features"])}


def _fc_bounds(fc) -> tuple[float, float, float, float]:
    bs = np.array([shape(f["geometry"]).bounds for f in fc["features"]])
    return float(bs[:, 0].min()), float(bs[:, 1].min()), float(bs[:, 2].max()), float(bs[:, 3].max())


def load_regions() -> dict:
    return json.loads((data_dir() / "regions" / "morocco_adm1.geojson").read_text(encoding="utf-8"))


def ingest_climate(start_year: int = 1991) -> dict:
    fc = load_regions()
    end_year = datetime.now(UTC).year
    monthly, daily = [], []
    d_end = date.today() - timedelta(days=5)
    d_start = d_end - timedelta(days=400)
    with NasaPowerConnector() as p:
        for f in fc["features"]:
            rid = f["properties"]["region_id"]
            mframes, dframes = [], []
            for lon, lat in f["properties"]["sample_points"]:
                try:
                    mframes.append(p.monthly(lon, lat, start_year, end_year))
                except ConnectorError:
                    mframes.append(p.monthly(lon, lat, start_year, end_year - 1))
                dframes.append(p.daily(lon, lat, d_start, d_end))
            m = pd.concat(mframes).groupby(level=0).mean()
            m["region_id"] = rid
            monthly.append(m)
            d = pd.concat(dframes).groupby(level=0).mean()
            d["region_id"] = rid
            daily.append(d)
            log.info("climate ingested for %s", rid)
    out = data_dir() / "regions"
    mdf = pd.concat(monthly).rename_axis("time").reset_index()
    ddf = pd.concat(daily).rename_axis("time").reset_index()
    mdf.to_csv(out / "climate_monthly.csv", index=False)
    ddf.to_csv(out / "climate_daily.csv", index=False)
    cat = Catalog()
    common = dict(
        source="NASA POWER (MERRA-2 / CERES)",
        source_url="https://power.larc.nasa.gov/",
        origin="observed",
        domain="shared",
        format="CSV",
        license="NASA open data — cite NASA POWER Project",
        acquired_at=utcnow_iso(),
        bbox=list(_fc_bounds(fc)),
        spatial_resolution="0.5° × 0.625°; mean of 4 sample points per region",
        notes="Reanalysis-based estimates. A region mean of 4 points is a coarse summary of large, heterogeneous regions.",
    )
    cat.upsert(
        DatasetRecord(
            id="shared.climate.monthly",
            name="Regional monthly precipitation & temperature",
            files=["regions/climate_monthly.csv"],
            observation_start=str(mdf.time.min())[:10],
            observation_end=str(mdf.time.max())[:10],
            processing=[
                ProcessingStep("monthly point API"),
                ProcessingStep("mm/day → monthly total"),
                ProcessingStep("mean of sample points"),
            ],
            quality={"rows": len(mdf), "missing_fraction": round(float(mdf.PRECIP_MM.isna().mean()), 4)},
            **common,
        )
    )
    cat.upsert(
        DatasetRecord(
            id="shared.climate.daily",
            name="Regional daily meteorology (last ~13 months)",
            files=["regions/climate_daily.csv"],
            observation_start=str(ddf.time.min())[:10],
            observation_end=str(ddf.time.max())[:10],
            processing=[ProcessingStep("daily point API"), ProcessingStep("mean of sample points")],
            quality={
                "rows": len(ddf),
                "missing_fraction": round(float(ddf.isna().mean(numeric_only=True).mean()), 4),
            },
            **common,
        )
    )
    return {"monthly_rows": len(mdf), "daily_rows": len(ddf)}


def ingest_firms() -> dict:
    fc = load_regions()
    geoms = [(f["properties"]["region_id"], shape(f["geometry"])) for f in fc["features"]]
    with FirmsConnector() as fi:
        df = fi.recent("7d")
    feats = []
    for r in df.itertuples():
        pt = Point(r.longitude, r.latitude)
        rid = next((rid for rid, g in geoms if g.contains(pt)), None)
        if rid is None:
            continue
        feats.append(
            {
                "type": "Feature",
                "geometry": {"type": "Point", "coordinates": [round(r.longitude, 5), round(r.latitude, 5)]},
                "properties": {
                    "region_id": rid,
                    "sensor": r.sensor,
                    "acq_datetime": r.acq_datetime.isoformat(),
                    "confidence": str(getattr(r, "confidence", "")),
                    "frp": float(getattr(r, "frp", np.nan)) if pd.notna(getattr(r, "frp", np.nan)) else None,
                    "daynight": getattr(r, "daynight", None),
                },
            }
        )
    out = data_dir() / "regions" / "firms_recent.geojson"
    acquired = utcnow_iso()
    out.write_text(
        json.dumps({"type": "FeatureCollection", "features": feats, "acquired_at": acquired}),
        encoding="utf-8",
    )
    times = [f["properties"]["acq_datetime"] for f in feats]
    Catalog().upsert(
        DatasetRecord(
            id="fire.firms.recent",
            name="NASA FIRMS active-fire detections (last 7 days at acquisition)",
            source="NASA LANCE FIRMS public feeds (VIIRS NOAA-20/21, S-NPP, MODIS)",
            source_url="https://firms.modaps.eosdis.nasa.gov/",
            origin="observed",
            domain="fire",
            format="GeoJSON",
            license="NASA open data — acknowledge LANCE FIRMS",
            acquired_at=acquired,
            observation_start=min(times)[:10] if times else None,
            observation_end=max(times)[:10] if times else None,
            bbox=list(_fc_bounds(fc)),
            spatial_resolution="375 m (VIIRS) / 1 km (MODIS)",
            files=["regions/firms_recent.geojson"],
            processing=[ProcessingStep("bbox filter"), ProcessingStep("point-in-region join")],
            quality={"detections": len(feats), "feed_errors": df.attrs.get("errors", [])},
            notes="Thermal anomalies, not confirmed wildfires. Snapshot at acquisition time — not a live feed.",
        )
    )
    return {"detections": len(feats)}


def main(argv=None) -> None:
    ap = argparse.ArgumentParser(description="Ingest national regional datasets")
    ap.add_argument("--skip-climate", action="store_true")
    args = ap.parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    res = {"regions": ingest_regions()}
    if not args.skip_climate:
        res["climate"] = ingest_climate()
    try:
        res["firms"] = ingest_firms()
    except ConnectorError as exc:
        res["firms"] = {"status": "failed", "error": str(exc)}
    print(json.dumps(res, indent=2))


if __name__ == "__main__":
    main()
