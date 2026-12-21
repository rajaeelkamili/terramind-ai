"""Satellite imagery ingestion onto an analysis grid (Sentinel-2 L2A, Sentinel-1 RTC, DEM, WorldCover)."""

from __future__ import annotations

import logging
import math
from collections.abc import Iterable
from concurrent.futures import ThreadPoolExecutor

import numpy as np
from rasterio.enums import Resampling

from ..connectors import EarthSearchConnector, PlanetaryComputerConnector, StacItem
from ..connectors.base import ConnectorError
from ..geospatial.raster import GridSpec, mosaic_first_valid, read_to_grid, scene_low_percentile
from ..preprocessing.optical import scl_valid_mask
from ..preprocessing.radiometry import resolve_boa_offset

log = logging.getLogger("terramind.ingestion")

S2_REFLECTANCE = ("blue", "green", "red", "nir", "swir16", "swir22")


def _covers(item: StacItem, bbox) -> float:
    """Fraction of bbox covered by the item's footprint bbox (cheap screening)."""
    if not item.bbox:
        return 0.0
    ix0, iy0, ix1, iy1 = item.bbox[:4]
    x0, y0, x1, y1 = bbox
    w = max(0.0, min(ix1, x1) - max(ix0, x0))
    h = max(0.0, min(iy1, y1) - max(iy0, y0))
    return (w * h) / ((x1 - x0) * (y1 - y0))


def search_s2(bbox, datetime_range: str, max_cloud: float = 20.0, limit: int = 200) -> list[StacItem]:
    with EarthSearchConnector() as es:
        items = es.search(
            "sentinel-2-l2a", bbox, datetime_range, limit=limit, query={"eo:cloud_cover": {"lt": max_cloud}}
        )
    items = [i for i in items if _covers(i, bbox) > 0]
    items.sort(key=lambda i: (i.cloud_cover or 0, i.datetime))
    return items


def s2_scale_offset(item: StacItem, band: str = "blue") -> tuple[float, float]:
    """Scale and offset to apply to the pixels of a scene, checked against the pixels themselves."""
    scale, declared = item.scale_offset(band)
    if math.isclose(scale, 1.0):  # catalogues without raster:bands → ESA L2A convention
        scale, declared = (
            1e-4,
            (-0.1 if item.properties.get("s2:processing_baseline", "00") >= "04.00" else 0.0),
        )
    dark = scene_low_percentile(item.assets["blue"]) if declared else None
    offset = resolve_boa_offset(
        item.id, declared, item.properties.get("earthsearch:boa_offset_applied"), dark
    )
    log.info("%s: declared offset %s, blue p0.1 %s -> applied %s", item.id, declared, dark, offset)
    return scale, offset


def _read_s2_item(item: StacItem, bands: Iterable[str], grid: GridSpec) -> dict[str, np.ndarray] | None:
    try:
        scl = read_to_grid(item.assets["scl"], grid, resampling=Resampling.nearest)
        valid = scl_valid_mask(scl)
        scale, offset = s2_scale_offset(item)  # ESA applies one offset to every reflectance band
        out = {}
        for b in bands:
            arr = read_to_grid(item.assets[b], grid, scale=scale, offset=offset, nodata=0)
            # Dark targets (water) can have a slightly negative reflectance once the offset is removed, which would flip
            # the sign of normalized-difference indices. Clamp to a physical floor.
            arr = np.where(np.isfinite(arr), np.maximum(arr, 1e-4), np.nan).astype("float32")
            arr[~valid] = np.nan
            out[b] = arr
        out["_valid"] = valid.astype("float32")
        return out
    except (ConnectorError, KeyError, OSError, ValueError) as exc:  # rasterio raises RasterioIOError(OSError)
        log.warning("skipping S2 item %s: %s", item.id, exc)
        return None


def s2_composite(
    items: list[StacItem],
    grid: GridSpec,
    bands=S2_REFLECTANCE,
    method: str = "median",
    max_items: int = 16,
    workers: int = 4,
    target_coverage: float = 0.98,
    min_obs: int = 1,
) -> tuple[dict[str, np.ndarray], dict]:
    """Cloud-masked composite. ``median`` for seasonal composites, ``first`` for best-available mosaics.

    Scenes are read in batches (ordered by cloud cover) until ``target_coverage`` of the grid has at
    least ``min_obs`` clear observations or ``max_items`` scenes were read — partial swaths and tile
    edges are therefore filled instead of silently leaving gaps.
    """
    reads, used = [], []
    for start in range(0, min(len(items), max_items), workers):
        batch = items[start : min(start + workers, max_items)]
        with ThreadPoolExecutor(workers) as ex:
            res = list(ex.map(lambda it: _read_s2_item(it, bands, grid), batch))
        for it, r in zip(batch, res, strict=True):
            if r is not None:
                reads.append(r)
                used.append(it)
        if reads:
            cnt = np.sum([r["_valid"] for r in reads], axis=0)
            if np.mean(cnt >= min_obs) >= target_coverage:
                break
    if not reads:
        raise ConnectorError("no Sentinel-2 scene could be read for this area/time window")
    comp: dict[str, np.ndarray] = {}
    for b in bands:
        stack = [r[b] for r in reads]
        if method == "median":
            with np.errstate(all="ignore"):
                comp[b] = np.nanmedian(np.stack(stack), axis=0).astype("float32")
        else:
            comp[b] = mosaic_first_valid(stack)
    valid_count = np.sum([r["_valid"] for r in reads], axis=0)
    meta = {
        "scenes": [i.id for i in used],
        "scenes_read": len(reads),
        "dates": sorted({i.datetime[:10] for i in used}),
        "method": method,
        "clear_observation_count_mean": round(float(np.mean(valid_count)), 2),
        "coverage": round(float(np.mean(valid_count >= 1)), 4),
    }
    return comp, meta


def s2_index_series(
    items: list[StacItem], grid: GridSpec, fn, bands: tuple[str, ...], workers: int = 4
) -> list[tuple[str, np.ndarray]]:
    """Compute an index per scene (cloud-masked) — used for historical water frequency and NDVI trends."""
    with ThreadPoolExecutor(workers) as ex:
        reads = list(ex.map(lambda it: (it, _read_s2_item(it, bands, grid)), items))
    out = []
    for it, r in reads:
        if r is None:
            continue
        out.append((it.datetime[:10], fn(*(r[b] for b in bands))))
    return out


def read_dem(grid: GridSpec, collection: str = "cop-dem-glo-30") -> tuple[np.ndarray, dict]:
    bbox = grid.bounds_wgs84()
    with EarthSearchConnector() as es:
        items = es.search(collection, bbox, "2000-01-01T00:00:00Z/2030-01-01T00:00:00Z", limit=50)
    if not items:
        raise ConnectorError("no Copernicus DEM tiles found for this area")
    layers = [read_to_grid(i.assets["data"], grid, resampling=Resampling.average) for i in items]
    return mosaic_first_valid(layers), {"tiles": [i.id for i in items], "collection": collection}


def read_worldcover(grid: GridSpec, year: str = "2021") -> tuple[np.ndarray, dict]:
    bbox = grid.bounds_wgs84()
    with PlanetaryComputerConnector() as pc:
        items = pc.search("esa-worldcover", bbox, f"{year}-01-01T00:00:00Z/{year}-12-31T23:59:59Z", limit=20)
    if not items:
        raise ConnectorError("no ESA WorldCover tiles found for this area")
    layers = [read_to_grid(i.assets["map"], grid, resampling=Resampling.mode, nodata=0) for i in items]
    return mosaic_first_valid(layers), {"tiles": [i.id for i in items], "year": year}


def search_s1_rtc(bbox, datetime_range: str) -> list[StacItem]:
    with PlanetaryComputerConnector() as pc:
        items = pc.search("sentinel-1-rtc", bbox, datetime_range, limit=100)
    return [i for i in items if "vv" in i.assets and _covers(i, bbox) > 0]


def s1_vv_mosaic(items: list[StacItem], grid: GridSpec, max_items: int = 4) -> tuple[np.ndarray, dict]:
    """Linear γ0 VV mosaic (first valid, items ordered by date). RTC already removes terrain effects."""
    items = sorted(items, key=lambda i: i.datetime)[:max_items]
    layers = []
    for it in items:
        try:
            layers.append(read_to_grid(it.assets["vv"], grid, resampling=Resampling.average, nodata=-32768))
        except (OSError, ValueError) as exc:
            log.warning("skipping S1 item %s: %s", it.id, exc)
    if not layers:
        raise ConnectorError("no Sentinel-1 RTC scene could be read")
    arr = mosaic_first_valid(layers)
    arr[arr <= 0] = np.nan
    return arr, {"scenes": [i.id for i in items], "dates": sorted({i.datetime[:10] for i in items})}
