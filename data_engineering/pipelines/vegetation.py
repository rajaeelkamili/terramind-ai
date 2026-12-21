"""Annual same-season Sentinel-2 NDVI composites for a vegetation study area (land degradation, drought VCI)."""

from __future__ import annotations

import argparse
import json
import logging

import numpy as np

from .. import data_dir
from ..geospatial.raster import grid_from_bbox, write_cog
from ..ingestion import imagery
from ..preprocessing.optical import ndvi
from ..preprocessing.radiometry import RadiometricOffsetError
from ..provenance import Catalog, DatasetRecord, ProcessingStep, utcnow_iso
from ..validation.geo import raster_quality
from .study_areas import VEGETATION_AREAS

log = logging.getLogger("terramind.pipeline.vegetation")


def run(area_key: str) -> dict:
    area = VEGETATION_AREAS[area_key]
    grid = grid_from_bbox(area.bbox, area.resolution_m)
    out = data_dir() / "vegetation" / area.key
    out.mkdir(parents=True, exist_ok=True)
    a, b = area.season.split("/")
    ndvi_by_year, meta = {}, {}
    for y in area.years:
        try:
            items = imagery.search_s2(area.bbox, f"{y}-{a}T00:00:00Z/{y}-{b}T23:59:59Z", max_cloud=15)
            comp, m = imagery.s2_composite(items, grid, bands=("red", "nir"), method="median", max_items=4)
            v = ndvi(comp["red"], comp["nir"])
            ndvi_by_year[y] = v
            meta[str(y)] = {**m, **raster_quality(v, (-1, 1))}
            log.info("NDVI %s: %d scenes", y, m["scenes_read"])
        except RadiometricOffsetError:  # wrong reflectances are worse than no result: stop
            raise
        except Exception as exc:
            meta[str(y)] = {"status": "failed", "error": str(exc)[:300]}
            log.warning("year %s failed: %s", y, exc)
    if len(ndvi_by_year) < 5:
        raise RuntimeError("fewer than 5 annual composites — trend analysis impossible")
    np.savez_compressed(out / "ndvi_annual.npz", **{str(k): v for k, v in ndvi_by_year.items()})
    for y, v in ndvi_by_year.items():
        write_cog(
            out / "layers" / f"ndvi_{y}.tif", v, grid, tags={"layer": f"ndvi_{y}", "season": area.season}
        )
    manifest = {
        "area": area.__dict__ | {"bbox": list(area.bbox), "years": list(area.years)},
        "grid": grid.to_dict(),
        "bounds_wgs84": list(grid.bounds_wgs84()),
        "years": meta,
        "created_at": utcnow_iso(),
        "origin": "real",
    }
    (out / "manifest.json").write_text(json.dumps(manifest, indent=2, default=str), encoding="utf-8")
    years = sorted(ndvi_by_year)
    Catalog().upsert(
        DatasetRecord(
            id=f"land.{area.key}.ndvi_annual",
            name=f"Annual NDVI composites {years[0]}–{years[-1]} ({area.season})",
            source="Copernicus Sentinel-2 L2A via Earth Search",
            source_url="https://earth-search.aws.element84.com/v1",
            origin="derived",
            domain="land_degradation",
            format="COG GeoTIFF",
            license="Copernicus Sentinel data licence",
            acquired_at=utcnow_iso(),
            observation_start=f"{years[0]}-{a}",
            observation_end=f"{years[-1]}-{b}",
            bbox=list(area.bbox),
            spatial_resolution=f"{area.resolution_m:.0f} m",
            crs=grid.crs,
            files=[f"vegetation/{area.key}/layers/ndvi_{y}.tif" for y in years],
            processing=[
                ProcessingStep("SCL cloud mask"),
                ProcessingStep("median of ≤4 scenes per season"),
                ProcessingStep("NDVI"),
            ],
            quality={"years": len(years)},
            notes="Same seasonal window each year to limit phenology effects.",
        )
    )
    return {"years": years}


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--area", default="draa_zagora", choices=sorted(VEGETATION_AREAS))
    args = ap.parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    print(run(args.area))


if __name__ == "__main__":
    main()
