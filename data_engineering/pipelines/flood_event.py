"""Flood event ingestion: builds a co-registered multimodal feature stack for one study area.

Outputs (under ``<data_dir>/flood/<area>/``):
  layers/*.tif   one Cloud-Optimized GeoTIFF per layer, with provenance tags
  stack.npz      all layers as float32 arrays (model input)
  manifest.json  grid, layer → modality map, per-step status, scenes used, quality metrics

Modalities (see docs/scientific_methodology):
  satellite      pre-event Sentinel-2 composite (+ pre-event Sentinel-1 VV when available)
  meteorological CHIRPS monthly precipitation, NASA POWER event rainfall
  geospatial     Copernicus DEM derivatives, ESA WorldCover land cover
  historical     multi-year Sentinel-2 water frequency and maximum MNDWI before the event
  target         newly inundated pixels = post-event water AND NOT pre-event water (Sentinel-2 MNDWI)

The target is a *weak label* derived automatically from satellite observations, not a manual
annotation. Post-event imagery is used ONLY to build the label, never as a model input (no leakage).
"""

from __future__ import annotations

import argparse
import calendar
import json
import logging
import time
from datetime import date
from pathlib import Path

import numpy as np
from rasterio.enums import Resampling

from .. import data_dir
from ..connectors import NasaPowerConnector
from ..connectors.base import ConnectorError
from ..geospatial.raster import GridSpec, grid_from_bbox, pixel_lonlat, read_to_grid, write_cog
from ..geospatial.terrain import drainage_features, slope_aspect
from ..ingestion import imagery
from ..preprocessing.optical import mndwi, ndvi, ndwi
from ..preprocessing.radiometry import RadiometricOffsetError
from ..preprocessing.sar import lee_filter, otsu_threshold, to_db, water_mask_from_db
from ..provenance import Catalog, DatasetRecord, ProcessingStep, utcnow_iso
from ..validation.geo import raster_quality
from .study_areas import FLOOD_AREAS, FloodEventArea

log = logging.getLogger("terramind.pipeline.flood")

WORLDCOVER_CLASSES = {
    10: "tree",
    20: "shrub",
    30: "grass",
    40: "crop",
    50: "built",
    60: "bare",
    80: "water",
    90: "wetland",
}
CHIRPS_MONTHLY = (
    "https://data.chc.ucsb.edu/products/CHIRPS/v3.0/monthly/global/tifs/chirps-v3.0.{y}.{m:02d}.tif"
)


class StackBuilder:
    def __init__(self, area: FloodEventArea, out: Path) -> None:
        self.area = area
        self.out = out
        self.grid: GridSpec = grid_from_bbox(area.bbox, area.resolution_m)
        self.layers: dict[str, np.ndarray] = {}
        self.modality: dict[str, str] = {}
        self.steps: dict[str, dict] = {}
        self.catalog = Catalog()

    # ------------------------------------------------------------------ helpers
    def add(self, name: str, arr: np.ndarray, modality: str) -> None:
        if arr.shape != self.grid.shape:
            raise ValueError(f"{name}: shape {arr.shape} != grid {self.grid.shape}")
        self.layers[name] = arr.astype("float32")
        self.modality[name] = modality

    def step(self, name: str, fn) -> None:
        t0 = time.time()
        log.info("▶ %s", name)
        try:
            meta = fn() or {}
            self.steps[name] = {**meta, "status": "ok", "seconds": round(time.time() - t0, 1)}
        except RadiometricOffsetError:  # wrong reflectances are worse than no result: stop
            raise
        except Exception as exc:  # each step is optional; failures are recorded, never hidden
            log.exception("step %s failed", name)
            self.steps[name] = {
                "status": "failed",
                "error": str(exc)[:500],
                "seconds": round(time.time() - t0, 1),
            }

    def record(
        self,
        rid: str,
        name: str,
        source: str,
        url: str,
        origin: str,
        files: list[str],
        window,
        res: str,
        lic: str,
        parents=(),
        steps=(),
        quality=None,
        notes="",
    ):
        self.catalog.upsert(
            DatasetRecord(
                id=rid,
                name=name,
                source=source,
                source_url=url,
                origin=origin,  # type: ignore[arg-type]
                domain="flood",
                format="COG GeoTIFF",
                license=lic,
                acquired_at=utcnow_iso(),
                observation_start=window[0],
                observation_end=window[1],
                bbox=list(self.area.bbox),
                spatial_resolution=res,
                crs=self.grid.crs,
                files=files,
                parents=list(parents),
                processing=[ProcessingStep(s) if isinstance(s, str) else s for s in steps],
                quality=quality or {},
                notes=notes,
            )
        )

    def _win(self, rng: str) -> tuple[str, str]:
        a, b = rng.split("/")
        return a[:10], b[:10]

    # ------------------------------------------------------------------ steps
    def post_event_water(self):
        items = imagery.search_s2(self.area.bbox, self.area.post_window, max_cloud=15)
        comp, meta = imagery.s2_composite(
            items, self.grid, bands=("green", "nir", "swir16"), method="first", max_items=16
        )
        m = mndwi(comp["green"], comp["swir16"])
        water = np.where(np.isfinite(m), (m > 0).astype("float32"), np.nan)
        self.add("post_mndwi", m, "label_source")
        self.add("post_water", water, "label_source")
        q = raster_quality(m, (-1, 1))
        q["water_area_km2"] = round(float(np.nansum(water)) * (self.area.resolution_m / 1000) ** 2, 2)
        self.record(
            f"flood.{self.area.key}.post_water",
            "Post-event surface water (Sentinel-2 MNDWI > 0)",
            "Copernicus Sentinel-2 L2A via Earth Search",
            "https://earth-search.aws.element84.com/v1",
            "derived",
            ["layers/post_water.tif", "layers/post_mndwi.tif"],
            (meta["dates"][0], meta["dates"][-1]),
            f"{self.area.resolution_m:.0f} m (resampled from 10–20 m)",
            "Copernicus Sentinel data licence",
            steps=["SCL cloud mask", "first-valid mosaic", "MNDWI (Xu 2006)", "threshold 0"],
            quality=q,
        )
        return {**meta, **q}

    def pre_event_satellite(self):
        items = imagery.search_s2(self.area.bbox, self.area.pre_window, max_cloud=10)
        comp, meta = imagery.s2_composite(items, self.grid, method="median", max_items=20, min_obs=2)
        self.add("pre_ndvi", ndvi(comp["red"], comp["nir"]), "satellite")
        self.add("pre_mndwi", mndwi(comp["green"], comp["swir16"]), "satellite")
        self.add("pre_ndwi", ndwi(comp["green"], comp["nir"]), "satellite")
        for b in ("red", "nir", "swir16", "swir22"):
            self.add(f"pre_{b}", comp[b], "satellite")
        pre_water = np.where(
            np.isfinite(self.layers["pre_mndwi"]), (self.layers["pre_mndwi"] > 0).astype("float32"), np.nan
        )
        self.add("pre_water", pre_water, "label_source")
        self.record(
            f"flood.{self.area.key}.pre_s2",
            "Pre-event Sentinel-2 median composite + indices",
            "Copernicus Sentinel-2 L2A via Earth Search",
            "https://earth-search.aws.element84.com/v1",
            "derived",
            ["layers/pre_ndvi.tif", "layers/pre_mndwi.tif"],
            self._win(self.area.pre_window),
            f"{self.area.resolution_m:.0f} m",
            "Copernicus Sentinel data licence",
            steps=["SCL cloud mask", "median composite", "NDVI/NDWI/MNDWI"],
            quality=raster_quality(self.layers["pre_ndvi"], (-1, 1)),
        )
        return meta

    def sentinel1(self):
        pre_rng = self.area.pre_window
        post_rng = self.area.post_window
        meta = {}
        pre_items = imagery.search_s1_rtc(self.area.bbox, pre_rng)
        if pre_items:
            vv, m = imagery.s1_vv_mosaic(pre_items, self.grid, max_items=3)
            self.add("pre_s1_vv_db", lee_filter(to_db(vv)), "satellite")
            meta["pre"] = m
        post_items = imagery.search_s1_rtc(self.area.bbox, post_rng)
        if post_items:
            vv, m = imagery.s1_vv_mosaic(post_items, self.grid, max_items=3)
            db = lee_filter(to_db(vv))
            water, thr = water_mask_from_db(db, threshold=min(otsu_threshold(db), -18.0))
            self.add("post_s1_vv_db", db, "label_source")
            self.add("post_s1_water", water, "label_source")
            meta["post"] = {**m, "otsu_threshold_db": thr}
            self.record(
                f"flood.{self.area.key}.s1_water",
                "Post-event SAR water (Sentinel-1 RTC VV, Lee + Otsu)",
                "Copernicus Sentinel-1 RTC via Microsoft Planetary Computer",
                "https://planetarycomputer.microsoft.com/dataset/sentinel-1-rtc",
                "derived",
                ["layers/post_s1_water.tif"],
                (m["dates"][0], m["dates"][-1]),
                f"{self.area.resolution_m:.0f} m",
                "Copernicus Sentinel data licence",
                steps=["RTC γ0 VV", "dB", "Lee 5x5", f"Otsu threshold {thr:.1f} dB (capped at -18 dB)"],
                quality=raster_quality(db),
            )
        if not meta:
            raise RuntimeError("no Sentinel-1 RTC scenes for the windows")
        return meta

    def historical(self):
        y0 = self.area.historical_years
        a, b = self.area.historical_months.split("/")
        series = []
        scenes = []
        skipped: dict[int, str] = {}
        for y in y0:
            try:
                items = imagery.search_s2(
                    self.area.bbox, f"{y}-{a}T00:00:00Z/{y}-{b}T23:59:59Z", max_cloud=10
                )
            except ConnectorError as exc:
                # The catalogue occasionally fails on large result pages: retry as monthly windows.
                log.warning("historical %s: %s — retrying with monthly windows", y, exc)
                items = []
                m0, m1 = int(a[:2]), int(b[:2])
                for mth in range(m0, m1 + 1):
                    last = calendar.monthrange(y, mth)[1]
                    try:
                        items += imagery.search_s2(
                            self.area.bbox,
                            f"{y}-{mth:02d}-01T00:00:00Z/{y}-{mth:02d}-{last}T23:59:59Z",
                            max_cloud=10,
                        )
                    except ConnectorError as exc2:
                        log.warning("historical %s-%02d skipped: %s", y, mth, exc2)
            # one clear date per year, possibly several tiles of that date
            if not items:
                skipped[y] = "no clear scenes or catalogue unavailable"
                continue
            comp, m = imagery.s2_composite(
                items,
                self.grid,
                bands=("green", "swir16"),
                method="first",
                max_items=12,
                target_coverage=0.95,
            )
            scenes += m["scenes"]
            series.append(mndwi(comp["green"], comp["swir16"]))
        if not series:
            raise RuntimeError("no historical scenes available")
        st = np.stack(series)
        with np.errstate(all="ignore"):
            freq = np.nanmean((st > 0).astype("float32") + np.where(np.isfinite(st), 0, np.nan), axis=0)
            mx = np.nanmax(st, axis=0)
        self.add("hist_water_frequency", freq, "historical")
        self.add("hist_max_mndwi", mx, "historical")
        self.record(
            f"flood.{self.area.key}.historical",
            f"Historical surface-water frequency {y0[0]}–{y0[-1]} (Sentinel-2)",
            "Copernicus Sentinel-2 L2A via Earth Search",
            "https://earth-search.aws.element84.com/v1",
            "derived",
            ["layers/hist_water_frequency.tif"],
            (f"{y0[0]}-{a}", f"{y0[-1]}-{b}"),
            f"{self.area.resolution_m:.0f} m",
            "Copernicus Sentinel data licence",
            steps=["one clear date per year", "MNDWI > 0", "temporal frequency"],
            quality=raster_quality(freq, (0, 1)),
        )
        return {"years_used": len(series), "years_skipped": skipped, "scenes": scenes}

    def terrain(self):
        dem, meta = imagery.read_dem(self.grid)
        slope, aspect = slope_aspect(dem, self.grid.res)
        self.add("elevation_m", dem, "geospatial")
        self.add("slope_deg", slope, "geospatial")
        self.add("aspect_sin", np.sin(np.radians(aspect)), "geospatial")
        self.add("aspect_cos", np.cos(np.radians(aspect)), "geospatial")
        for k, v in drainage_features(dem, self.grid.res).items():
            self.add(k, v, "geospatial")
        # local relief: elevation relative to the 2 km neighbourhood mean (captures closed basins)
        from scipy import ndimage

        k = max(3, int(2000 / self.grid.res) | 1)
        z = np.where(np.isfinite(dem), dem, np.nanmean(dem))
        self.add(
            "relative_elevation_2km_m", (dem - ndimage.uniform_filter(z, k)).astype("float32"), "geospatial"
        )
        self.record(
            f"flood.{self.area.key}.terrain",
            "Terrain derivatives (Copernicus DEM GLO-30)",
            "Copernicus DEM GLO-30 via Earth Search",
            "https://registry.opendata.aws/copernicus-dem/",
            "derived",
            ["layers/elevation_m.tif", "layers/slope_deg.tif", "layers/height_above_drainage_m.tif"],
            ("2011-01-01", "2015-12-31"),
            f"{self.area.resolution_m:.0f} m (averaged from 30 m)",
            "Copernicus DEM licence (free, attribution required)",
            steps=[
                "mosaic",
                "slope/aspect",
                "priority-flood fill",
                "D8 accumulation",
                "drainage ≥ 2 km²",
                "Euclidean HAND approximation",
            ],
            quality=raster_quality(dem, (-500, 5000)),
            notes="TanDEM-X acquisitions 2011–2015.",
        )
        return meta

    def landcover(self):
        lc, meta = imagery.read_worldcover(self.grid)
        for code, name in WORLDCOVER_CLASSES.items():
            self.add(
                f"lc_{name}", np.where(np.isfinite(lc), (lc == code).astype("float32"), np.nan), "geospatial"
            )
        self.add("landcover_code", lc, "reference")
        vals, counts = np.unique(lc[np.isfinite(lc)], return_counts=True)
        self.record(
            f"flood.{self.area.key}.worldcover",
            "ESA WorldCover 2021 land cover",
            "ESA WorldCover via Microsoft Planetary Computer",
            "https://esa-worldcover.org/",
            "observed",
            ["layers/landcover_code.tif"],
            ("2021-01-01", "2021-12-31"),
            f"{self.area.resolution_m:.0f} m (mode of 10 m)",
            "CC-BY 4.0 © ESA WorldCover project 2021",
            steps=["mode resampling", "one-hot classes"],
            quality={
                "class_fractions": {
                    WORLDCOVER_CLASSES.get(int(v), str(int(v))): round(c / counts.sum(), 4)
                    for v, c in zip(vals, counts, strict=True)
                }
            },
        )
        return meta

    def meteorology(self):
        meta: dict = {}
        d0, d1 = self.area.rainfall_window
        # CHIRPS monthly totals (0.05°) — bilinear to grid
        y, mth = int(d0[:4]), int(d0[5:7])
        try:
            chirps = read_to_grid(
                CHIRPS_MONTHLY.format(y=y, m=mth), self.grid, resampling=Resampling.bilinear, nodata=-9999
            )
            chirps[chirps < 0] = np.nan
            self.add("chirps_month_precip_mm", chirps, "meteorological")
            meta["chirps"] = {"month": f"{y}-{mth:02d}", **raster_quality(chirps, (0, 2000))}
            self.record(
                f"flood.{self.area.key}.chirps",
                f"CHIRPS v3.0 precipitation {y}-{mth:02d}",
                "UCSB Climate Hazards Center",
                "https://www.chc.ucsb.edu/data/chirps",
                "observed",
                ["layers/chirps_month_precip_mm.tif"],
                (d0, d1),
                "0.05° (bilinear to grid)",
                "Public domain — cite Climate Hazards Center CHIRPS v3.0",
                steps=["window read", "bilinear resampling"],
                quality=meta["chirps"],
                notes="Satellite–station blended estimate.",
            )
        except Exception as exc:
            meta["chirps"] = {"status": "failed", "error": str(exc)[:300]}
        # NASA POWER daily — event totals at a coarse lattice, inverse-distance weighted to the grid
        minx, miny, maxx, maxy = self.area.bbox
        lons = np.unique(np.round(np.linspace(minx, maxx, 3), 3))
        lats = np.unique(np.round(np.linspace(miny, maxy, 2), 3))
        pts = []
        with NasaPowerConnector() as p:
            for lo in lons:
                for la in lats:
                    df = p.daily(
                        float(lo),
                        float(la),
                        date.fromisoformat(d0),
                        date.fromisoformat(d1),
                        params=("PRECTOTCORR",),
                    )
                    pts.append((lo, la, float(df.PRECTOTCORR.sum()), float(df.PRECTOTCORR.max())))
        rr, cc = np.mgrid[0 : self.grid.height, 0 : self.grid.width]
        glon, glat = pixel_lonlat(self.grid, rr.ravel(), cc.ravel())
        glon, glat = np.asarray(glon), np.asarray(glat)
        P = np.array(pts)
        d = np.hypot(glon[:, None] - P[:, 0], glat[:, None] - P[:, 1]) + 1e-6
        w = 1 / d**2
        for j, name in ((2, "power_event_precip_mm"), (3, "power_max_daily_precip_mm")):
            self.add(
                name, ((w @ P[:, j]) / w.sum(1)).reshape(self.grid.shape).astype("float32"), "meteorological"
            )
        meta["power_points"] = [
            dict(lon=float(a), lat=float(b), total_mm=round(c, 1), max_mm=round(e, 1)) for a, b, c, e in pts
        ]
        self.record(
            f"flood.{self.area.key}.power",
            "NASA POWER daily precipitation (event window)",
            "NASA POWER (MERRA-2)",
            "https://power.larc.nasa.gov/",
            "observed",
            ["layers/power_event_precip_mm.tif"],
            (d0, d1),
            "0.5° × 0.625° (IDW to grid)",
            "NASA open data",
            steps=["daily point API", "event total & max", "inverse-distance weighting"],
            quality={"points": meta["power_points"]},
            notes="Reanalysis product: coarse; within a ~70 km study area it is nearly constant.",
        )
        return meta

    # ------------------------------------------------------------------ run
    def load_existing(self) -> None:
        """Resume from a previous run so single steps can be re-executed (``--only``)."""
        with np.load(self.out / "stack.npz") as z:
            self.layers = {k: z[k] for k in z.files}
        m = json.loads((self.out / "manifest.json").read_text(encoding="utf-8"))
        self.modality, self.steps = m["layers"], m["steps"]

    def run(self, only: list[str] | None = None) -> dict:
        self.out.mkdir(parents=True, exist_ok=True)
        if only:
            self.load_existing()
        for name, fn in [
            ("post_event_water", self.post_event_water),
            ("pre_event_satellite", self.pre_event_satellite),
            ("terrain", self.terrain),
            ("landcover", self.landcover),
            ("meteorology", self.meteorology),
            ("historical", self.historical),
            ("sentinel1", self.sentinel1),
        ]:
            if only and name not in only:
                continue
            self.step(name, fn)
        if "post_water" in self.layers and "pre_water" in self.layers:
            pw, prw = self.layers["post_water"], self.layers["pre_water"]
            lab = np.where(
                np.isfinite(pw) & np.isfinite(prw), ((pw == 1) & (prw == 0)).astype("float32"), np.nan
            )
            self.add("flood_label", lab, "target")
        if "post_s1_water" in self.layers and "post_water" in self.layers:
            a, b = self.layers["post_water"], self.layers["post_s1_water"]
            m = np.isfinite(a) & np.isfinite(b)
            inter = np.sum((a == 1) & (b == 1) & m)
            union = np.sum(((a == 1) | (b == 1)) & m)
            self.steps["cross_sensor_agreement"] = {
                "status": "ok",
                "iou_s2_vs_s1": round(float(inter / union), 4) if union else None,
                "s2_water_km2": round(float(np.sum((a == 1) & m)) * (self.grid.res / 1000) ** 2, 2),
                "s1_water_km2": round(float(np.sum((b == 1) & m)) * (self.grid.res / 1000) ** 2, 2),
                "note": "Agreement between two independent sensors; neither is ground truth.",
            }
        layers_dir = self.out / "layers"
        for name, arr in self.layers.items():
            write_cog(
                layers_dir / f"{name}.tif",
                arr,
                self.grid,
                tags={"layer": name, "modality": self.modality[name], "area": self.area.key},
            )
        np.savez_compressed(self.out / "stack.npz", **self.layers)
        manifest = {
            "area": self.area.__dict__
            | {"bbox": list(self.area.bbox), "historical_years": list(self.area.historical_years)},
            "grid": self.grid.to_dict(),
            "bounds_wgs84": list(self.grid.bounds_wgs84()),
            "layers": self.modality,
            "steps": self.steps,
            "created_at": utcnow_iso(),
            "origin": "real",
        }
        (self.out / "manifest.json").write_text(json.dumps(manifest, indent=2, default=str), encoding="utf-8")
        return manifest


def main(argv=None) -> None:
    ap = argparse.ArgumentParser(description="Build the multimodal flood feature stack for a study area")
    ap.add_argument("--area", default="iriqui_2024", choices=sorted(FLOOD_AREAS))
    ap.add_argument("--only", nargs="*", help="re-run only these steps on an existing stack")
    args = ap.parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    area = FLOOD_AREAS[args.area]
    m = StackBuilder(area, data_dir() / "flood" / area.key).run(only=args.only)
    print(json.dumps({k: v.get("status") for k, v in m["steps"].items()}, indent=2))


if __name__ == "__main__":
    main()
