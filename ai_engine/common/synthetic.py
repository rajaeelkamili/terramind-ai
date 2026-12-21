"""Synthetic flood stack for tests, CI and the clearly-labelled demonstration mode.

The generator produces a terrain surface with a closed basin and channels, then a *known* flooding
rule plus noise, so model code can be exercised end-to-end without network access. Every output is
tagged ``origin = synthetic``. Nothing produced here is ever presented as an observation.
"""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
from scipy import ndimage

from data_engineering.geospatial.raster import grid_from_bbox, write_cog
from data_engineering.provenance import utcnow_iso

SYNTH_BBOX = (-6.0, 31.0, -5.8, 31.15)  # arbitrary location, labelled synthetic everywhere


def make_synthetic_flood_stack(out: Path, seed: int = 3) -> Path:
    rng = np.random.default_rng(seed)
    grid = grid_from_bbox(SYNTH_BBOX, 200.0)
    h, w = grid.height, grid.width
    yy, xx = np.mgrid[0:h, 0:w] / max(h, w)
    elev = (
        800
        + 120 * ((xx - 0.5) ** 2 + (yy - 0.55) ** 2)
        + ndimage.gaussian_filter(rng.normal(0, 25, (h, w)), 4)
    )
    slope = np.hypot(*np.gradient(elev, 200.0))
    hand = elev - ndimage.minimum_filter(elev, 15)
    rain = 60 + 30 * xx + rng.normal(0, 2, (h, w))
    hist = np.clip(ndimage.gaussian_filter((elev < np.percentile(elev, 4)).astype(float), 2), 0, 1)
    ndvi = np.clip(0.12 + 0.05 * rng.standard_normal((h, w)), -0.1, 0.8)
    mndwi = -0.4 + 0.3 * hist + 0.05 * rng.standard_normal((h, w))
    logit = -2.0 - 0.25 * hand - 3 * slope + 0.02 * (rain - 60) + 3 * hist + rng.normal(0, 0.5, (h, w))
    label = (1 / (1 + np.exp(-logit)) > 0.5).astype("float32")
    layers = {
        "pre_ndvi": ndvi,
        "pre_mndwi": mndwi,
        "elevation_m": elev,
        "slope_deg": np.degrees(np.arctan(slope)),
        "height_above_drainage_m": hand,
        "power_event_precip_mm": rain,
        "hist_water_frequency": hist,
        "flood_label": label,
        "post_water": label,
        "pre_water": np.zeros_like(label),
    }
    modality = {
        "pre_ndvi": "satellite",
        "pre_mndwi": "satellite",
        "elevation_m": "geospatial",
        "slope_deg": "geospatial",
        "height_above_drainage_m": "geospatial",
        "power_event_precip_mm": "meteorological",
        "hist_water_frequency": "historical",
        "flood_label": "target",
        "post_water": "label_source",
        "pre_water": "label_source",
    }
    out.mkdir(parents=True, exist_ok=True)
    np.savez_compressed(out / "stack.npz", **{k: v.astype("float32") for k, v in layers.items()})
    manifest = {
        "area": {"key": "synthetic_demo", "name": "SYNTHETIC demonstration basin", "bbox": list(SYNTH_BBOX)},
        "grid": grid.to_dict(),
        "bounds_wgs84": list(grid.bounds_wgs84()),
        "layers": modality,
        "steps": {"synthetic_generator": {"status": "ok", "seed": seed}},
        "created_at": utcnow_iso(),
        "origin": "synthetic",
    }
    (out / "layers").mkdir(exist_ok=True)
    for name in (
        "post_water",
        "flood_label",
        "pre_ndvi",
        "elevation_m",
        "slope_deg",
        "height_above_drainage_m",
        "hist_water_frequency",
    ):
        write_cog(
            out / "layers" / f"{name}.tif",
            layers[name].astype("float32"),
            grid,
            tags={"origin": "synthetic", "generator": "terramind synthetic"},
        )
    (out / "manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    return out
