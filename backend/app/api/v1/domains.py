"""Map layers and the four environmental risk domains."""

from __future__ import annotations

from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from sqlalchemy.orm import Session

from ...database.session import get_db
from ...models import EnvironmentalIndicator
from ...services import analytics, layers
from ...services.analytics import NotAvailable

router = APIRouter()


def _na(exc: NotAvailable):
    return HTTPException(
        404,
        {
            "code": "not_available",
            "message": f"Analysis not produced yet: {exc}. Run the corresponding pipeline/job.",
        },
    )


# ------------------------------------------------------------------ maps
@router.get("/maps/layers", tags=["maps"])
def list_layers(domain: str | None = None):
    return [
        lyr.public()
        for lyr in layers.registry().values()
        if domain is None or lyr.domain in (domain, "shared")
    ]


@router.get("/maps/layers/{layer_id}", tags=["maps"])
def get_layer(layer_id: str):
    lyr = layers.registry().get(layer_id)
    if not lyr:
        raise HTTPException(404, "Layer not found")
    return lyr.public()


@router.get(
    "/maps/layers/{layer_id}/image.png", tags=["maps"], responses={200: {"content": {"image/png": {}}}}
)
def layer_image(layer_id: str):
    lyr = layers.registry().get(layer_id)
    if not lyr or lyr.kind != "raster":
        raise HTTPException(404, "Raster layer not found")
    return Response(
        layers.render_png(lyr), media_type="image/png", headers={"Cache-Control": "public, max-age=600"}
    )


@router.get("/maps/layers/{layer_id}/value", tags=["maps"])
def layer_value(layer_id: str, lon: float = Query(ge=-180, le=180), lat: float = Query(ge=-90, le=90)):
    lyr = layers.registry().get(layer_id)
    if not lyr or lyr.kind != "raster":
        raise HTTPException(404, "Raster layer not found")
    return {
        "layer": layer_id,
        "lon": lon,
        "lat": lat,
        "value": layers.value_at(lyr, lon, lat),
        "units": lyr.units,
        "origin": lyr.origin,
    }


@router.get("/maps/vector/{layer_id}", tags=["maps"])
def vector(layer_id: str):
    try:
        if layer_id == "fire.firms":
            return analytics.firms_geojson()
        if layer_id in ("shared.regions", "drought.spi3"):
            from .core import regions_geojson

            return regions_geojson()
    except NotAvailable as exc:
        raise _na(exc) from exc
    raise HTTPException(404, "Vector layer not found")


# ------------------------------------------------------------------ flood
@router.get("/flood/areas", tags=["flood"])
def flood_areas():
    return analytics.flood_areas()


@router.get("/flood/{area}/manifest", tags=["flood"])
def flood_manifest(area: str):
    try:
        return analytics.flood_manifest(area)
    except NotAvailable as exc:
        raise _na(exc) from exc


@router.get("/flood/{area}/report", tags=["flood"])
def flood_report(area: str):
    """Ablation, fusion comparison, calibration, SHAP importance and limitations for a study area."""
    try:
        return analytics.flood_report(area)
    except NotAvailable as exc:
        raise _na(exc) from exc


@router.get("/flood/{area}/inspect", tags=["flood"])
def flood_inspect(area: str, lon: float = Query(ge=-180, le=180), lat: float = Query(ge=-90, le=90)):
    """Point inspection: observations, model inputs per modality, probability and SHAP contributions."""
    try:
        return analytics.flood_inspect(area, lon, lat)
    except NotAvailable as exc:
        raise _na(exc) from exc


# ------------------------------------------------------------------ fire
@router.get("/fire/summary", tags=["fire"])
def fire_summary():
    try:
        f = analytics.fire()
    except NotAvailable as exc:
        raise _na(exc) from exc
    return {k: v for k, v in f.items() if k != "regions"} | {
        "regions": {k: {kk: vv for kk, vv in v.items() if kk != "series"} for k, v in f["regions"].items()}
    }


@router.get("/fire/detections", tags=["fire"])
def fire_detections():
    try:
        return analytics.firms_geojson()
    except NotAvailable as exc:
        raise _na(exc) from exc


@router.get("/fire/regions/{region_id}/weather", tags=["fire"])
def fire_weather(region_id: str):
    try:
        r = analytics.fire()["regions"].get(region_id)
    except NotAvailable as exc:
        raise _na(exc) from exc
    if not r:
        raise HTTPException(404, "Region not found")
    return r


# ------------------------------------------------------------------ drought
@router.get("/drought/summary", tags=["drought"])
def drought_summary():
    try:
        d = analytics.drought()
    except NotAvailable as exc:
        raise _na(exc) from exc
    return {k: v for k, v in d.items() if k != "regions"} | {
        "regions": {
            k: {kk: vv for kk, vv in v.items() if kk not in ("series", "annual_precip_mm")}
            for k, v in d["regions"].items()
        }
    }


@router.get("/drought/indicator-map", tags=["drought"])
def indicator_map(
    indicator: str = Query("spi3", pattern="^(spi3|spi12|t_anom)$"),
    month: str | None = Query(None, pattern=r"^\d{4}-\d{2}$"),
    db: Session = Depends(get_db),
):
    """Regional indicator values for one month, read from the environmental_indicators table."""
    months = [
        r[0]
        for r in db.query(EnvironmentalIndicator.time)
        .filter(EnvironmentalIndicator.indicator == indicator)
        .distinct()
        .order_by(EnvironmentalIndicator.time)
    ]
    if not months:
        raise HTTPException(404, {"code": "not_available", "message": "Indicators not computed yet"})
    target = datetime.strptime(month, "%Y-%m") if month else months[-1]
    rows = (
        db.query(EnvironmentalIndicator)
        .filter(EnvironmentalIndicator.indicator == indicator, EnvironmentalIndicator.time == target)
        .all()
    )
    return {
        "indicator": indicator,
        "month": target.strftime("%Y-%m"),
        "values": {r.region_id: round(r.value, 3) for r in rows},
        "available_months": [m.strftime("%Y-%m") for m in months],
        "origin": "derived",
    }


@router.get("/drought/regions/{region_id}", tags=["drought"])
def drought_region(region_id: str):
    try:
        r = analytics.drought()["regions"].get(region_id)
    except NotAvailable as exc:
        raise _na(exc) from exc
    if not r:
        raise HTTPException(404, "Region not found")
    return r


@router.get("/drought/forecast-benchmark", tags=["drought"])
def forecast_benchmark():
    try:
        return analytics.forecast()
    except NotAvailable as exc:
        raise _na(exc) from exc


# ------------------------------------------------------------------ land degradation
@router.get("/land-degradation/areas", tags=["land-degradation"])
def land_areas():
    return analytics.land()


@router.get("/land-degradation/{area}", tags=["land-degradation"])
def land_area(area: str):
    try:
        return analytics.land(area)
    except NotAvailable as exc:
        raise _na(exc) from exc
