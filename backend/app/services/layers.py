"""Map layer registry and raster rendering.

Layers are discovered from files that actually exist (pipeline outputs and model artefacts). A layer
is never listed unless its data is present, and each carries its ``origin`` and source datasets so the
UI can label observed vs derived vs model vs synthetic content.
"""

from __future__ import annotations

import json
import threading
from dataclasses import asdict, dataclass, field
from functools import lru_cache
from pathlib import Path

import numpy as np
import rasterio
from pyproj import Transformer

from data_engineering.geospatial.raster import GridSpec, colorize, reproject_to_wgs84, to_png_bytes

from ..core import files
from ..core.config import get_settings

PALETTES = {  # same stops as frontend/src/theme/tokens.ts ("PISÉ" pop identity; rasters are drawn on a light survey map)
    "water": [(0, "#f2eee8"), (1, "#2c6a82")],
    "binary_water": [(0, "#000000"), (1, "#2c6a82")],
    "susceptibility": [
        (0, "#f4f0e9"),
        (0.33, "#c9dce2"),
        (0.66, "#6e9fb2"),
        (1, "#22485a"),
    ],  # model output, low → high
    "elevation": [(0, "#f2eee8"), (0.35, "#d8cbb3"), (0.65, "#a48e6e"), (1, "#5e4e3b")],
    "ndvi": [
        (0, "#f2eee8"),
        (0.2, "#e2e2b9"),
        (0.4, "#c1d09a"),
        (0.6, "#8fae6e"),
        (0.8, "#5e8547"),
        (1, "#3b5a2a"),
    ],
    "mndwi": [(0, "#8b4a1c"), (0.45, "#e0c7a8"), (0.5, "#e9e2d6"), (1, "#2c6a82")],
    "precip": [(0, "#f2eee8"), (0.5, "#8db4c4"), (1, "#2c6a82")],
    "trend": [
        (0, "#8b4a1c"),
        (0.25, "#ddb08f"),
        (0.5, "#e9e2d6"),
        (0.75, "#b5c99a"),
        (1, "#4f6b35"),
    ],  # decline – stable – greening
    "spi": [
        (0, "#8b3a12"),
        (1 / 6, "#e0863a"),
        (2 / 6, "#ffd98a"),
        (0.5, "#fdf8f0"),
        (4 / 6, "#bfe6f5"),
        (5 / 6, "#4fb3da"),
        (1, "#1b5a74"),
    ],  # dry – wet
    "slope": [(0, "#f2eee8"), (1, "#7e5b0c")],
    "hand": [(0, "#2c6a82"), (0.3, "#8db4c4"), (1, "#f2eee8")],
    "frequency": [(0, "#f2eee8"), (1, "#2c6a82")],
}


@dataclass
class Layer:
    id: str
    title: str
    domain: str
    kind: str  # raster | vector
    origin: str  # observed | derived | model | synthetic
    category: str  # observation | indicator | susceptibility | reference | input
    description: str
    units: str = ""
    palette: str = "susceptibility"
    vmin: float = 0.0
    vmax: float = 1.0
    path: str = ""  # absolute path (raster) – not exposed
    bounds: list[float] | None = None
    period: str = ""
    source_datasets: list[str] = field(default_factory=list)
    caveat: str = ""
    discrete: dict[str, str] | None = None

    def public(self) -> dict:
        d = asdict(self)
        d.pop("path")
        d["legend"] = {
            "palette": PALETTES.get(self.palette, []),
            "vmin": self.vmin,
            "vmax": self.vmax,
            "units": self.units,
            "discrete": self.discrete,
        }
        d["image_url"] = f"/api/v1/maps/layers/{self.id}/image.png" if self.kind == "raster" else None
        return d


_LOCK = threading.Lock()


def _flood_layers(area_dir: Path, art: Path) -> list[Layer]:
    man_p = area_dir / "manifest.json"
    if not man_p.exists():
        return []
    man = json.loads(man_p.read_text(encoding="utf-8"))
    key = man["area"]["key"]
    origin_real = man.get("origin", "real") == "real"
    o = lambda real: real if origin_real else "synthetic"  # noqa: E731
    b = man["bounds_wgs84"]
    post_dates = man["steps"].get("post_event_water", {}).get("dates", [])
    pre_dates = man["steps"].get("pre_event_satellite", {}).get("dates", [])
    specs = [
        (
            "post_water",
            "Observed surface water after the event",
            "observation",
            "binary_water",
            0,
            1,
            "",
            f"Sentinel-2 {', '.join(post_dates[:3])}",
            [f"flood.{key}.post_water"],
            "Optical water mask (MNDWI > 0). Clouds and shadows are excluded; not a flood forecast.",
            {"1": "water", "0": "no water"},
        ),
        (
            "flood_label",
            "Newly inundated land (post minus pre-event water)",
            "observation",
            "binary_water",
            0,
            1,
            "",
            "event",
            [f"flood.{key}.post_water", f"flood.{key}.pre_s2"],
            "Weak label derived from satellite observations; used as model target.",
            {"1": "newly inundated", "0": "not inundated"},
        ),
        (
            "post_s1_water",
            "Observed SAR water (Sentinel-1, after event)",
            "observation",
            "binary_water",
            0,
            1,
            "",
            "post-event",
            [f"flood.{key}.s1_water"],
            "Otsu threshold on VV backscatter; dry sand can also be dark in arid areas.",
            {"1": "water", "0": "no water"},
        ),
        (
            "post_mndwi",
            "Post-event MNDWI",
            "input",
            "mndwi",
            -0.6,
            0.6,
            "index",
            "post-event",
            [f"flood.{key}.post_water"],
            "",
            None,
        ),
        (
            "pre_ndvi",
            "Pre-event NDVI (median composite)",
            "input",
            "ndvi",
            -0.05,
            0.5,
            "index",
            f"{pre_dates[0] if pre_dates else ''}…",
            [f"flood.{key}.pre_s2"],
            "",
            None,
        ),
        (
            "elevation_m",
            "Elevation (Copernicus DEM)",
            "reference",
            "elevation",
            None,
            None,
            "m",
            "2011–2015",
            [f"flood.{key}.terrain"],
            "",
            None,
        ),
        ("slope_deg", "Slope", "reference", "slope", 0, 15, "°", "", [f"flood.{key}.terrain"], "", None),
        (
            "height_above_drainage_m",
            "Height above nearest drainage (approx.)",
            "reference",
            "hand",
            0,
            40,
            "m",
            "",
            [f"flood.{key}.terrain"],
            "Euclidean approximation of HAND.",
            None,
        ),
        (
            "hist_water_frequency",
            "Historical water frequency (pre-event years)",
            "input",
            "frequency",
            0,
            1,
            "fraction",
            "",
            [f"flood.{key}.historical"],
            "",
            None,
        ),
        (
            "chirps_month_precip_mm",
            "Event-month precipitation (CHIRPS)",
            "input",
            "precip",
            None,
            None,
            "mm",
            "",
            [f"flood.{key}.chirps"],
            "",
            None,
        ),
    ]
    out = []
    for name, title, cat, pal, vmin, vmax, units, period, src, caveat, disc in specs:
        p = area_dir / "layers" / f"{name}.tif"
        if not p.exists():
            continue
        if vmin is None:
            with rasterio.open(p) as ds:
                a = ds.read(1, out_shape=(1, max(1, ds.height // 4), max(1, ds.width // 4)))
            vmin, vmax = float(np.nanpercentile(a, 2)), float(np.nanpercentile(a, 98))
        origin = o("derived" if cat in ("observation", "input", "reference") else "model")
        out.append(
            Layer(
                f"flood.{key}.{name}",
                title,
                "flood",
                "raster",
                origin,
                cat,
                f"{man['area']['name']}",
                units,
                pal,
                vmin,
                vmax,
                str(p),
                b,
                period,
                src,
                caveat,
                disc,
            )
        )
    sus = art / "flood" / key / "susceptibility_oof.tif"
    if sus.exists():
        out.append(
            Layer(
                f"flood.{key}.susceptibility",
                "Flood susceptibility (out-of-fold model estimate)",
                "flood",
                "raster",
                o("model"),
                "susceptibility",
                "XGBoost early fusion of satellite, meteorological, geospatial and historical features; each pixel predicted by a model that did not see its 5 km block.",
                "probability",
                "susceptibility",
                0,
                1,
                str(sus),
                b,
                "event-conditioned",
                [
                    f"flood.{key}.{x}"
                    for x in ("pre_s2", "terrain", "worldcover", "chirps", "power", "historical")
                ],
                "Susceptibility to inundation under this event's forcing — NOT a forecast of a future flood.",
            )
        )
    return out


def _land_layers(art: Path, data: Path) -> list[Layer]:
    out = []
    for summ in (art / "land_degradation").glob("*/summary.json"):
        s = json.loads(summ.read_text(encoding="utf-8"))
        key = summ.parent.name
        b = s["bounds_wgs84"]
        yrs = s["years"]
        out.append(
            Layer(
                f"land.{key}.trend_class",
                "NDVI trend class (screening)",
                "land_degradation",
                "raster",
                "derived",
                "indicator",
                s["area"]["name"],
                "class",
                "trend",
                -1,
                1,
                str(summ.parent / "trend_class.tif"),
                b,
                f"{yrs[0]}–{yrs[-1]}",
                [f"land.{key}.ndvi_annual"],
                "Significant decline is a screening signal, not a desertification diagnosis.",
                {"-1": "persistent decline", "0": "no significant trend", "1": "greening"},
            )
        )
        out.append(
            Layer(
                f"land.{key}.sen_slope",
                "NDVI Theil–Sen slope",
                "land_degradation",
                "raster",
                "derived",
                "indicator",
                s["area"]["name"],
                "NDVI / yr",
                "trend",
                -0.03,
                0.03,
                str(summ.parent / "sen_slope.tif"),
                b,
                f"{yrs[0]}–{yrs[-1]}",
                [f"land.{key}.ndvi_annual"],
            )
        )
        for y in (yrs[0], yrs[-1]):
            p = data / "vegetation" / key / "layers" / f"ndvi_{y}.tif"
            if p.exists():
                out.append(
                    Layer(
                        f"land.{key}.ndvi_{y}",
                        f"NDVI spring {y}",
                        "land_degradation",
                        "raster",
                        "derived",
                        "input",
                        s["area"]["name"],
                        "index",
                        "ndvi",
                        -0.05,
                        0.6,
                        str(p),
                        b,
                        str(y),
                        [f"land.{key}.ndvi_annual"],
                    )
                )
    return out


@lru_cache(maxsize=1)
def _registry_cached(stamp: float) -> dict[str, Layer]:
    s = get_settings()
    layers: list[Layer] = []
    flood_root = s.data_dir / "flood"
    if flood_root.exists():
        for d in sorted(flood_root.iterdir()):
            if d.is_dir():
                layers += _flood_layers(d, s.artifacts_dir)
    layers += _land_layers(s.artifacts_dir, s.data_dir)
    vec = [
        Layer(
            "shared.regions",
            "Administrative regions (ADM1)",
            "shared",
            "vector",
            "observed",
            "reference",
            "geoBoundaries gbOpen ADM1",
            source_datasets=["shared.regions.adm1"],
        ),
        Layer(
            "drought.spi3",
            "SPI-3 by region (latest month)",
            "drought",
            "vector",
            "derived",
            "indicator",
            "Standardized Precipitation Index, 3-month",
            units="SPI",
            palette="spi",
            vmin=-2.5,
            vmax=2.5,
            source_datasets=["shared.climate.monthly"],
        ),
        Layer(
            "fire.firms",
            "FIRMS active-fire detections (7-day snapshot)",
            "fire",
            "vector",
            "observed",
            "observation",
            "NASA FIRMS VIIRS/MODIS",
            source_datasets=["fire.firms.recent"],
            caveat="Thermal anomalies; snapshot at acquisition time, not live.",
        ),
    ]
    if (s.data_dir / "regions" / "morocco_adm1.geojson").exists():
        layers = (
            vec[:1]
            + ([vec[1]] if (s.artifacts_dir / "regional" / "drought.json").exists() else [])
            + ([vec[2]] if (s.data_dir / "regions" / "firms_recent.geojson").exists() else [])
            + layers
        )
    return {lyr.id: lyr for lyr in layers}


def _stamp() -> float:
    s = get_settings()
    paths = [
        s.data_dir / "catalog.json",
        *files.listing(s.artifacts_dir, "flood/*/report.json"),
        *files.listing(s.artifacts_dir, "land_degradation/*/summary.json"),
        *files.listing(s.data_dir, "flood/*/manifest.json"),
    ]
    return max((sig[0] / 1e9 for p in paths if (sig := files.signature(p))), default=0.0)


def registry() -> dict[str, Layer]:
    return _registry_cached(_stamp())


@lru_cache(maxsize=64)
def _render(path: str, palette: str, vmin: float, vmax: float, mtime: float) -> tuple[bytes, list[float]]:
    with rasterio.open(path) as ds:
        arr = ds.read(1).astype("float32")
        if ds.nodata is not None and np.isfinite(ds.nodata):
            arr[arr == ds.nodata] = np.nan
        grid = GridSpec(ds.crs.to_string(), tuple(ds.transform)[:6], ds.width, ds.height)
    wgs, bounds = reproject_to_wgs84(arr, grid)
    if palette == "binary_water":
        wgs = np.where(wgs >= 0.5, 1.0, np.nan)
        rgba = colorize(wgs, PALETTES["water"], 0, 1, alpha=235)
    else:
        rgba = colorize(wgs, PALETTES[palette], vmin, vmax)
    return to_png_bytes(rgba), list(bounds)


def render_png(layer: Layer) -> bytes:
    with _LOCK:
        png, _ = _render(layer.path, layer.palette, layer.vmin, layer.vmax, Path(layer.path).stat().st_mtime)
    return png


def value_at(layer: Layer, lon: float, lat: float) -> float | None:
    with rasterio.open(layer.path) as ds:
        x, y = Transformer.from_crs("EPSG:4326", ds.crs, always_xy=True).transform(lon, lat)
        r, c = ds.index(x, y)
        if not (0 <= r < ds.height and 0 <= c < ds.width):
            return None
        v = float(ds.read(1, window=((r, r + 1), (c, c + 1)))[0, 0])
    return v if np.isfinite(v) else None
