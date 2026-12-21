"""Raster I/O on a common analysis grid.

Every layer that enters a model is resampled onto one :class:`GridSpec` (CRS + affine transform + shape),
so pixels of different modalities are co-registered. Reads stream only the needed window of a remote
Cloud-Optimized GeoTIFF through GDAL's /vsicurl/ driver, using overviews when the target is coarser.
"""

from __future__ import annotations

import io
import json
import logging
import math
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import numpy as np
import rasterio
from affine import Affine
from pyproj import Transformer
from rasterio import shutil as rio_shutil
from rasterio.enums import Resampling
from rasterio.io import MemoryFile
from rasterio.vrt import WarpedVRT
from rasterio.warp import reproject, transform_bounds

from ..validation.geo import validate_bbox, validate_crs

log = logging.getLogger("terramind.raster")

GDAL_ENV = {
    "GDAL_DISABLE_READDIR_ON_OPEN": "EMPTY_DIR",
    "CPL_VSIL_CURL_ALLOWED_EXTENSIONS": ".tif,.TIF,.tiff",
    "GDAL_HTTP_MULTIRANGE": "YES",
    "GDAL_HTTP_MERGE_CONSECUTIVE_RANGES": "YES",
    "GDAL_HTTP_MAX_RETRY": "4",
    "GDAL_HTTP_RETRY_DELAY": "2",
    "AWS_NO_SIGN_REQUEST": "YES",
    "VSI_CACHE": "TRUE",
}


@dataclass(frozen=True)
class GridSpec:
    crs: str
    transform: tuple[float, ...]  # affine a, b, c, d, e, f
    width: int
    height: int

    @property
    def affine(self) -> Affine:
        return Affine(*self.transform[:6])

    @property
    def shape(self) -> tuple[int, int]:
        return self.height, self.width

    @property
    def res(self) -> float:
        return abs(self.transform[0])

    def bounds(self) -> tuple[float, float, float, float]:
        a = self.affine
        minx, maxy = a.c, a.f
        return minx, maxy + a.e * self.height, minx + a.a * self.width, maxy

    def bounds_wgs84(self) -> tuple[float, float, float, float]:
        return transform_bounds(self.crs, "EPSG:4326", *self.bounds(), densify_pts=21)

    def to_dict(self) -> dict[str, Any]:
        return {
            "crs": self.crs,
            "transform": list(self.transform),
            "width": self.width,
            "height": self.height,
        }

    @classmethod
    def from_dict(cls, d: dict[str, Any]) -> GridSpec:
        return cls(d["crs"], tuple(d["transform"]), int(d["width"]), int(d["height"]))


def utm_epsg_for(lon: float, lat: float) -> int:
    zone = int(math.floor((lon + 180) / 6) + 1)
    return (32600 if lat >= 0 else 32700) + zone


def grid_from_bbox(bbox_wgs84, resolution_m: float, crs: str | None = None) -> GridSpec:
    """Metric analysis grid (UTM by default) covering a lon/lat bounding box, snapped to the resolution."""
    minx, miny, maxx, maxy = validate_bbox(bbox_wgs84)
    crs = crs or f"EPSG:{utm_epsg_for((minx + maxx) / 2, (miny + maxy) / 2)}"
    x0, y0, x1, y1 = transform_bounds("EPSG:4326", crs, minx, miny, maxx, maxy, densify_pts=21)
    x0 = math.floor(x0 / resolution_m) * resolution_m
    y1 = math.ceil(y1 / resolution_m) * resolution_m
    w = int(math.ceil((x1 - x0) / resolution_m))
    h = int(math.ceil((y1 - y0) / resolution_m))
    t = Affine(resolution_m, 0, x0, 0, -resolution_m, y1)
    return GridSpec(crs, tuple(t)[:6], w, h)


def read_to_grid(
    href: str,
    grid: GridSpec,
    *,
    band: int = 1,
    resampling: Resampling = Resampling.average,
    scale: float = 1.0,
    offset: float = 0.0,
    nodata: float | None = None,
) -> np.ndarray:
    """Warp one band of a (remote) raster onto ``grid``. Nodata → NaN. Applies radiometric scale/offset."""
    path = f"/vsicurl/{href}" if href.startswith("http") else href
    with rasterio.Env(**GDAL_ENV), rasterio.open(path) as src:
        validate_crs(src.crs)
        src_nodata = nodata if nodata is not None else src.nodata
        with WarpedVRT(
            src,
            crs=grid.crs,
            transform=grid.affine,
            width=grid.width,
            height=grid.height,
            resampling=resampling,
            src_nodata=src_nodata,
            nodata=src_nodata if src_nodata is not None else 0,
            dtype="float32",
        ) as vrt:
            arr = vrt.read(band, masked=True)
    out = arr.astype("float32").filled(np.nan)
    return out * scale + offset


def scene_low_percentile(href: str, q: float = 0.1, max_size: int = 686) -> float:
    """Low percentile of the non-zero raw values of a whole raster, read from its overviews (cheap)."""
    path = f"/vsicurl/{href}" if href.startswith("http") else href
    with rasterio.Env(**GDAL_ENV), rasterio.open(path) as src:
        k = max(1, math.ceil(max(src.height, src.width) / max_size))
        arr = src.read(1, out_shape=(max(1, src.height // k), max(1, src.width // k)))
    arr = arr[arr > 0]
    if arr.size == 0:
        raise ValueError(f"no valid pixel in {href.split('?')[0]}")
    return float(np.percentile(arr, q))


def mosaic_first_valid(layers: list[np.ndarray]) -> np.ndarray:
    """Combine co-registered arrays, keeping the first finite value per pixel (order = priority)."""
    if not layers:
        raise ValueError("no layers to mosaic")
    out = layers[0].copy()
    for lyr in layers[1:]:
        m = ~np.isfinite(out) & np.isfinite(lyr)
        out[m] = lyr[m]
    return out


def write_cog(
    path: Path, arrays: dict[str, np.ndarray] | np.ndarray, grid: GridSpec, tags: dict | None = None
) -> Path:
    """Write float32 bands as a Cloud-Optimized GeoTIFF with provenance tags; NaN is the nodata value."""
    if isinstance(arrays, np.ndarray):
        arrays = {"band1": arrays}
    names = list(arrays)
    path.parent.mkdir(parents=True, exist_ok=True)
    profile = {
        "driver": "COG",
        "dtype": "float32",
        "count": len(names),
        "width": grid.width,
        "height": grid.height,
        "crs": grid.crs,
        "transform": grid.affine,
        "nodata": float("nan"),
        "compress": "deflate",
        "predictor": 3,
    }
    mem = MemoryFile()
    with mem.open(**{**profile, "driver": "GTiff"}) as dst:
        for i, n in enumerate(names, start=1):
            dst.write(arrays[n].astype("float32"), i)
            dst.set_band_description(i, n)
        dst.update_tags(
            **{k: (json.dumps(v) if not isinstance(v, str) else v) for k, v in (tags or {}).items()}
        )
        rio_shutil.copy(dst, str(path), driver="COG", compress="DEFLATE", predictor=3)
    mem.close()
    return path


def reproject_to_wgs84(
    arr: np.ndarray, grid: GridSpec, max_size: int = 1400
) -> tuple[np.ndarray, tuple[float, float, float, float]]:
    """Reproject an analysis-grid array to a lon/lat grid for web display (MapLibre image sources)."""
    west, south, east, north = grid.bounds_wgs84()
    aspect = (east - west) / (north - south)
    h = min(max_size, max(grid.height, 64))
    w = max(1, int(round(h * aspect)))
    if w > max_size:
        w, h = max_size, int(round(max_size / aspect))
    dst_t = rasterio.transform.from_bounds(west, south, east, north, w, h)
    out = np.full((h, w), np.nan, dtype="float32")
    reproject(
        arr.astype("float32"),
        out,
        src_transform=grid.affine,
        src_crs=grid.crs,
        dst_transform=dst_t,
        dst_crs="EPSG:4326",
        src_nodata=np.nan,
        dst_nodata=np.nan,
        resampling=Resampling.nearest,
    )
    return out, (west, south, east, north)


def pixel_lonlat(grid: GridSpec, rows: np.ndarray, cols: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    xs, ys = rasterio.transform.xy(grid.affine, rows, cols)
    tr = Transformer.from_crs(grid.crs, "EPSG:4326", always_xy=True)
    return tr.transform(np.asarray(xs), np.asarray(ys))


def lonlat_to_pixel(grid: GridSpec, lon: float, lat: float) -> tuple[int, int] | None:
    tr = Transformer.from_crs("EPSG:4326", grid.crs, always_xy=True)
    x, y = tr.transform(lon, lat)
    row, col = rasterio.transform.rowcol(grid.affine, x, y)
    if 0 <= row < grid.height and 0 <= col < grid.width:
        return int(row), int(col)
    return None


def to_png_bytes(rgba: np.ndarray) -> bytes:
    from PIL import Image

    buf = io.BytesIO()
    Image.fromarray(rgba, mode="RGBA").save(buf, format="PNG", optimize=True)
    return buf.getvalue()


def colorize(
    arr: np.ndarray, stops: list[tuple[float, str]], vmin: float, vmax: float, alpha: int = 230
) -> np.ndarray:
    """Map values to RGBA using linear interpolation between colour stops; NaN → transparent."""
    t = np.clip((arr - vmin) / (vmax - vmin if vmax > vmin else 1), 0, 1)
    pos = np.array([s[0] for s in stops])
    cols = np.array([[int(c[i : i + 2], 16) for i in (1, 3, 5)] for _, c in stops], dtype="float32")
    rgba = np.zeros((*arr.shape, 4), dtype="uint8")
    for ch in range(3):
        rgba[..., ch] = np.interp(np.nan_to_num(t), pos, cols[:, ch]).astype("uint8")
    rgba[..., 3] = np.where(np.isfinite(arr), alpha, 0)
    return rgba
