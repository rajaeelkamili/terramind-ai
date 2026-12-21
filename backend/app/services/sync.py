"""Synchronise file-based pipeline outputs (catalog, regions, experiment runs, reports) into the database.

Idempotent: safe to run at every start-up and after every job.
"""

from __future__ import annotations

import json
import logging
from datetime import datetime

import pandas as pd
from sqlalchemy.orm import Session

from data_engineering.connectors.credentialed import connector_status
from data_engineering.provenance import Catalog

from ..core.config import get_settings
from ..core.security import hash_password
from ..models import (
    Dataset,
    DataSource,
    EnvironmentalIndicator,
    ModelExperiment,
    ModelVersion,
    Region,
    Role,
    User,
)

log = logging.getLogger("terramind.sync")

SOURCE_OF = {
    "Earth Search": "earth_search",
    "Planetary Computer": "planetary_computer",
    "NASA POWER": "nasa_power",
    "FIRMS": "nasa_firms",
    "geoBoundaries": "geoboundaries",
    "Climate Hazards": "chirps",
    "Copernicus DEM": "earth_search",
}


def ensure_roles_and_admin(db: Session) -> None:
    s = get_settings()
    for name, desc in (
        ("viewer", "Read-only access"),
        ("analyst", "Run analyses and generate reports"),
        ("admin", "Full administration"),
    ):
        if not db.get(Role, name):
            db.add(Role(name=name, description=desc))
    db.flush()
    if not db.query(User).first():
        db.add(
            User(
                email=s.admin_email,
                full_name="Platform administrator",
                password_hash=hash_password(s.admin_password),
                role="admin",
            )
        )
        log.info("bootstrap admin account created")
    db.commit()


def sync_sources(db: Session) -> int:
    for c in connector_status():
        obj = db.get(DataSource, c["key"]) or DataSource(key=c["key"])
        obj.name, obj.provider, obj.homepage, obj.license, obj.auth = (
            c["name"],
            c["provider"],
            c["homepage"],
            c["license"],
            c["auth"],
        )
        obj.credentials_configured = c["credentials_configured"]
        obj.meta = {
            k: c[k]
            for k in (
                "description",
                "spatial_resolution",
                "temporal_coverage",
                "geographic_coverage",
                "modalities",
                "rate_limit_per_sec",
            )
        } | {"notes": c.get("notes", "")}
        db.merge(obj)
    db.commit()
    return db.query(DataSource).count()


def sync_catalog(db: Session) -> int:
    items = Catalog(get_settings().data_dir / "catalog.json").load()
    for rid, r in items.items():
        src_key = next((v for k, v in SOURCE_OF.items() if k.lower() in r["source"].lower()), None)
        db.merge(
            Dataset(
                id=rid,
                name=r["name"],
                domain=r["domain"],
                origin=r["origin"],
                source=r["source"],
                source_url=r["source_url"],
                source_key=src_key,
                format=r["format"],
                license=r["license"],
                acquired_at=r["acquired_at"],
                observation_start=r.get("observation_start"),
                observation_end=r.get("observation_end"),
                bbox=r.get("bbox"),
                spatial_resolution=r["spatial_resolution"],
                crs=r.get("crs", "EPSG:4326"),
                files=r.get("files", []),
                parents=r.get("parents", []),
                processing=r.get("processing", []),
                quality=r.get("quality", {}),
                status=r.get("status", "ready"),
                notes=r.get("notes", ""),
            )
        )
    db.commit()
    return len(items)


def sync_regions(db: Session) -> int:
    p = get_settings().data_dir / "regions" / "morocco_adm1.geojson"
    if not p.exists():
        return 0
    fc = json.loads(p.read_text(encoding="utf-8"))
    for f in fc["features"]:
        pr = f["properties"]
        db.merge(
            Region(
                id=pr["region_id"],
                name=pr["name"],
                geojson=f["geometry"],
                centroid_lon=pr["centroid"][0],
                centroid_lat=pr["centroid"][1],
                bbox=pr["bbox"],
                source_dataset_id="shared.regions.adm1",
            )
        )
    db.commit()
    return len(fc["features"])


def sync_indicators(db: Session) -> int:
    p = get_settings().artifacts_dir / "regional" / "drought.json"
    if not p.exists() or not db.query(Region).count():
        return 0
    d = json.loads(p.read_text(encoding="utf-8"))
    db.query(EnvironmentalIndicator).filter(
        EnvironmentalIndicator.indicator.in_(["spi3", "spi12", "t_anom"])
    ).delete(synchronize_session=False)
    rows = []
    for rid, r in d["regions"].items():
        for s in r["series"]:
            t = datetime.fromisoformat(s["month"])
            for ind in ("spi3", "spi12", "t_anom"):
                if s.get(ind) is not None:
                    rows.append(
                        EnvironmentalIndicator(
                            region_id=rid,
                            time=t,
                            indicator=ind,
                            value=s[ind],
                            origin="derived",
                            method=d["method"][:250],
                        )
                    )
    db.add_all(rows)
    db.commit()
    return len(rows)


def sync_models(db: Session) -> int:
    from ai_engine.common.tracking import list_runs

    s = get_settings()
    n = 0
    for run in list_runs():
        db.merge(
            ModelExperiment(
                run_id=run["run_id"],
                experiment=run["experiment"],
                name=run["name"],
                status=run.get("status", "unknown"),
                params=run.get("params", {}),
                metrics=run.get("metrics", {}),
                tags=run.get("tags", {}),
                started_at=run.get("started_at", ""),
                finished_at=run.get("finished_at", ""),
            )
        )
        n += 1
    db.flush()
    for rep_p in (s.artifacts_dir / "flood").glob("*/report.json"):
        rep = json.loads(rep_p.read_text(encoding="utf-8"))
        best = rep["fusion"].get("early (XGBoost)", {}).get("pooled_oof", {})
        synthetic = rep.get("origin") == "synthetic"
        db.merge(
            ModelVersion(
                id=f"flood-susceptibility-xgb@{rep['area']}",
                name="Flood susceptibility — XGBoost early fusion",
                domain="flood",
                version=rep["run_id"][:15],
                maturity="synthetic-demo" if synthetic else "experimental",
                task=rep["task"],
                algorithm="XGBoost (hist), early fusion",
                modalities=rep["model"]["modalities"],
                features=rep["model"]["features"],
                training_datasets=[f"flood.{rep['area']}.*"],
                metrics={"spatial_cv_pooled": best},
                artifact_path=rep["artifacts"]["model"],
                run_id=rep["run_id"],
                limitations=rep["limitations"],
            )
        )
        lr = rep["ablation"].get("full (+historical)", {}).get("logistic_regression", {}).get("pooled_oof")
        if lr:
            db.merge(
                ModelVersion(
                    id=f"flood-susceptibility-logreg@{rep['area']}",
                    name="Flood susceptibility — logistic regression baseline",
                    domain="flood",
                    version=rep["run_id"][:15],
                    maturity="baseline",
                    task=rep["task"],
                    algorithm="Standardised logistic regression (transparent baseline)",
                    modalities=rep["model"]["modalities"],
                    features=rep["model"]["features"],
                    training_datasets=[f"flood.{rep['area']}.*"],
                    metrics={"spatial_cv_pooled": lr},
                    run_id=rep["run_id"],
                    limitations=rep["limitations"],
                )
            )
    fc_p = s.artifacts_dir / "regional" / "forecast.json"
    if fc_p.exists():
        fc = json.loads(fc_p.read_text(encoding="utf-8"))
        db.merge(
            ModelVersion(
                id="precip-forecast-xgb@regional",
                name="Monthly precipitation 1-month-ahead — XGBoost lags",
                domain="drought",
                version=fc.get("run_id", "")[:15],
                maturity="baseline",
                task=fc["task"],
                algorithm="XGBoost regressor on lags + seasonality",
                modalities=["meteorological", "historical"],
                features=[
                    "lag1",
                    "lag2",
                    "lag3",
                    "lag12",
                    "roll3",
                    "month_sin",
                    "month_cos",
                    "climatology",
                    "region",
                ],
                training_datasets=["shared.climate.monthly"],
                metrics=fc["metrics"] | {"skill_vs_climatology": fc["mae_skill_vs_climatology"]},
                run_id=fc.get("run_id"),
                limitations=["Small skill over climatology; not an operational forecast."],
            )
        )
    db.merge(
        ModelVersion(
            id="fire-susceptibility@national",
            name="Fire susceptibility model",
            domain="fire",
            version="-",
            maturity="unavailable",
            task="Wildfire susceptibility from FIRMS history + weather + vegetation",
            algorithm="planned: gradient boosting with spatial CV",
            modalities=["satellite", "meteorological", "geospatial", "historical"],
            limitations=["Requires FIRMS archive (FIRMS_MAP_KEY) for training labels."],
        )
    )
    agreement: dict = {}
    for man_p in sorted((get_settings().data_dir / "flood").glob("*/manifest.json")):
        man = json.loads(man_p.read_text(encoding="utf-8"))
        csa = man.get("steps", {}).get("cross_sensor_agreement", {})
        if man.get("origin", "real") == "real" and "iou_s2_vs_s1" in csa:
            agreement[man["area"]["key"]] = {
                "iou_vs_optical": csa["iou_s2_vs_s1"],
                "s1_water_km2": csa.get("s1_water_km2"),
                "s2_water_km2": csa.get("s2_water_km2"),
                "note": "agreement between two independent sensors, not accuracy against ground truth",
            }
    db.merge(
        ModelVersion(
            id="sar-water-otsu@baseline",
            name="SAR water detection (Lee + Otsu)",
            domain="flood",
            version="1.0",
            maturity="baseline",
            metrics=agreement,
            task="Observed open-water mapping from Sentinel-1 VV backscatter",
            algorithm="Threshold (Otsu, capped at -18 dB)",
            modalities=["satellite"],
            limitations=["Dry sand and radar shadow produce false positives in arid terrain."],
        )
    )
    db.merge(
        ModelVersion(
            id="optical-water-mndwi@baseline",
            name="Optical water detection (MNDWI > 0)",
            domain="flood",
            version="1.0",
            maturity="baseline",
            task="Observed open-water mapping from Sentinel-2 L2A",
            algorithm="Spectral index threshold",
            modalities=["satellite"],
            limitations=["Cloud-covered pixels excluded; turbid shallow water may be missed."],
        )
    )
    db.commit()
    return n


def sync_all(db: Session) -> dict:
    ensure_roles_and_admin(db)
    out = {}
    for name, fn in (
        ("sources", sync_sources),
        ("catalog", sync_catalog),
        ("regions", sync_regions),
        ("indicators", sync_indicators),
        ("models", sync_models),
    ):
        try:
            out[name] = fn(db)
        except (OSError, ValueError, KeyError, pd.errors.ParserError) as exc:
            db.rollback()
            log.exception("sync %s failed", name)
            out[name] = f"failed: {exc}"
    return out
