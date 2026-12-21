"""Regional analyses (drought, fire weather, forecasting, land degradation) → JSON/COG artefacts.

Run: ``python -m ai_engine.analyses [drought|fire|forecast|land|all]``
"""

from __future__ import annotations

import argparse
import json
import logging
from pathlib import Path

import numpy as np
import pandas as pd

from data_engineering import artifacts_dir, data_dir
from data_engineering.geospatial.raster import GridSpec, write_cog
from data_engineering.provenance import utcnow_iso

from .common.tracking import Run
from .drought.indicators import classify_spi, spi, temperature_anomaly, vci
from .fire.fire_weather import firms_summary, hdw_proxy
from .forecasting.precipitation import benchmark
from .land_degradation.trend import classify, theil_sen_mk

log = logging.getLogger("terramind.analyses")


def _out(name: str) -> Path:
    d = artifacts_dir() / "regional"
    d.mkdir(parents=True, exist_ok=True)
    return d / name


def _f(v):
    return None if v is None or (isinstance(v, float) and not np.isfinite(v)) else round(float(v), 3)


def drought() -> dict:
    m = pd.read_csv(data_dir() / "regions" / "climate_monthly.csv", parse_dates=["time"])
    regions = {}
    for rid, g in m.groupby("region_id"):
        s = g.set_index("time")["PRECIP_MM"].asfreq("MS")
        t = g.set_index("time")["T2M"].asfreq("MS")
        s3, s12 = spi(s, 3), spi(s, 12)
        ta = temperature_anomaly(t)
        last = s.dropna().index.max()
        latest3 = s3.loc[:last].dropna(subset=["spi"]).tail(1)
        latest12 = s12.loc[:last].dropna(subset=["spi"]).tail(1)
        series = pd.DataFrame({"precip_mm": s, "spi3": s3.spi, "spi12": s12.spi, "t_anom": ta}).loc["2000":]
        regions[rid] = {
            "latest_month": str(last.date()),
            "spi3": {
                "value": _f(latest3.spi.iloc[0]) if len(latest3) else None,
                "month": str(latest3.index[0].date()) if len(latest3) else None,
            },
            "spi12": {
                "value": _f(latest12.spi.iloc[0]) if len(latest12) else None,
                "month": str(latest12.index[0].date()) if len(latest12) else None,
            },
            "unreliable_months_fraction_spi3": _f(1 - s3.reliable.loc["1991":].mean()),
            "temp_anomaly_c": _f(ta.dropna().iloc[-1]) if ta.notna().any() else None,
            "annual_precip_mm": {
                str(y): _f(v) for y, v in s.groupby(s.index.year).sum(min_count=12).dropna().items()
            },
            "series": [
                {
                    "month": str(i.date()),
                    "precip_mm": _f(r.precip_mm),
                    "spi3": _f(r.spi3),
                    "spi12": _f(r.spi12),
                    "t_anom": _f(r.t_anom),
                }
                for i, r in series.iterrows()
            ],
        }
        regions[rid]["spi3"]["class"] = classify_spi(regions[rid]["spi3"]["value"])
        regions[rid]["spi12"]["class"] = classify_spi(regions[rid]["spi12"]["value"])
    months = [p["month"] for p in next(iter(regions.values()))["series"]] if regions else []
    national = []
    for i, mth in enumerate(months):
        vals = [
            r["series"][i]["spi12"]
            for r in regions.values()
            if i < len(r["series"]) and r["series"][i]["spi12"] is not None
        ]
        national.append(
            {"month": mth, "spi12_mean": _f(np.mean(vals)) if vals else None, "regions": len(vals)}
        )
    res = {
        "generated_at": utcnow_iso(),
        "origin": "derived",
        "national_series": national,
        "source_datasets": ["shared.climate.monthly"],
        "method": "SPI (McKee 1993), gamma fit per calendar month, reference 1991–2020; temperature anomaly vs 1991–2020",
        "limitations": [
            "Regional means of 4 NASA POWER sample points (~50 km reanalysis) — large regions are heterogeneous.",
            "SPI is left empty where >60% of reference months are dry (hyper-arid regions): the gamma fit is degenerate.",
            "Latest months of POWER can be revised; SPI uses the last complete month available.",
        ],
        "regions": regions,
    }
    _out("drought.json").write_text(json.dumps(res), encoding="utf-8")
    return {"regions": len(regions)}


def fire() -> dict:
    d = pd.read_csv(data_dir() / "regions" / "climate_daily.csv", parse_dates=["time"])
    regions = {}
    for rid, g in d.groupby("region_id"):
        g = g.set_index("time").sort_index()
        h = hdw_proxy(g).dropna()
        last7 = h.tail(7).mean()
        pct = float((h < last7).mean() * 100)
        regions[rid] = {
            "hdw_last7_mean": _f(last7),
            "hdw_percentile_in_record": round(pct, 1),
            "record": {
                "start": str(h.index.min().date()),
                "end": str(h.index.max().date()),
                "days": int(len(h)),
            },
            "series": [
                {
                    "date": str(i.date()),
                    "hdw": _f(v),
                    "t_max": _f(g.T2M_MAX.get(i)),
                    "rh": _f(g.RH2M.get(i)),
                    "wind": _f(g.WS2M.get(i)),
                }
                for i, v in h.tail(120).items()
            ],
        }
    fp = data_dir() / "regions" / "firms_recent.geojson"
    firms = (
        json.loads(fp.read_text(encoding="utf-8")) if fp.exists() else {"features": [], "acquired_at": None}
    )
    res = {
        "generated_at": utcnow_iso(),
        "origin": "derived",
        "source_datasets": ["shared.climate.daily", "fire.firms.recent"],
        "method": "Hot-Dry-Windy Index surface daily proxy (Srock et al. 2018) from NASA POWER; FIRMS detection counts",
        "limitations": [
            "HDW proxy uses daily max temperature, daily-mean humidity and 2 m wind — not the original 0–500 hPa sub-daily formulation.",
            "Percentiles are relative to the ~13-month record ingested, not to a long climatology.",
            "No fire susceptibility model is trained: the FIRMS archive (needed for labels) requires a FIRMS_MAP_KEY.",
        ],
        "firms": {"acquired_at": firms.get("acquired_at"), **firms_summary(firms["features"])},
        "regions": regions,
        "susceptibility_model": {
            "status": "not_trained",
            "reason": "historical FIRMS archive requires FIRMS_MAP_KEY; see docs/datasets",
        },
    }
    _out("fire.json").write_text(json.dumps(res), encoding="utf-8")
    return {"regions": len(regions), "detections": res["firms"]["detections"]}


def forecast() -> dict:
    m = pd.read_csv(data_dir() / "regions" / "climate_monthly.csv", parse_dates=["time"])
    res = benchmark(m)
    res.update(generated_at=utcnow_iso(), origin="model", source_datasets=["shared.climate.monthly"])
    run = Run("precipitation_forecasting", "regional-1m-ahead", params=res["split"])
    for k, v in res["metrics"].items():
        run.log_metrics(k, v)
    res["run_id"] = run.id
    run.finish()
    _out("forecast.json").write_text(json.dumps(res), encoding="utf-8")
    return {"best": res["best_model"]}


def land(area: str = "draa_zagora") -> dict:
    root = data_dir() / "vegetation" / area
    manifest = json.loads((root / "manifest.json").read_text(encoding="utf-8"))
    grid = GridSpec.from_dict(manifest["grid"])
    with np.load(root / "ndvi_annual.npz") as z:
        years = np.array(sorted(int(k) for k in z.files))
        stack = np.stack([z[str(y)] for y in years])
    res = theil_sen_mk(stack, years.astype(float))
    cls = classify(stack, res)
    veg = np.nanmax(stack, 0) > 0.2  # pixels that were vegetated at least once (oases, fields)
    bare = np.isfinite(cls) & ~veg
    # Trends on bare desert are not vegetation change, so classification is restricted to pixels that were
    # vegetated at least once. The bare-soil median is kept as a control: it should stay flat, and a drift
    # means a radiometric or processing problem (that is how a doubly-subtracted Sentinel-2 offset showed up).
    bare_drift = (
        {str(y): _f(np.nanmedian(v[bare])) for y, v in zip(years, stack, strict=True)} if bare.any() else {}
    )
    cls = np.where(veg, cls, np.nan).astype("float32")
    out = artifacts_dir() / "land_degradation" / area
    write_cog(out / "sen_slope.tif", res["sen_slope"], grid, tags={"layer": "ndvi_sen_slope_per_year"})
    write_cog(
        out / "trend_class.tif",
        cls,
        grid,
        tags={"layer": "trend_class", "legend": "-1 decline, 0 none, 1 greening"},
    )
    vc = vci(dict(zip(years.tolist(), stack, strict=True)))
    px_km2 = (grid.res / 1000) ** 2
    valid = np.isfinite(cls)
    summary = {
        "generated_at": utcnow_iso(),
        "origin": "derived",
        "area": manifest["area"],
        "bounds_wgs84": manifest["bounds_wgs84"],
        "years": years.tolist(),
        "method": "Theil–Sen slope + Mann–Kendall (p<0.05), |slope| ≥ 0.005 NDVI/yr, early-vs-late 3-year means",
        "area_km2": {
            "study_area": round(float((np.isfinite(stack).any(0)).sum() * px_km2), 1),
            "analysed_vegetated": round(float(valid.sum() * px_km2), 1),
            "persistent_decline": round(float((cls == -1).sum() * px_km2), 2),
            "greening": round(float((cls == 1).sum() * px_km2), 2),
        },
        "bare_soil_median_ndvi_by_year": bare_drift,
        "ndvi_mean_by_year_vegetated": {
            str(y): _f(np.nanmean(v[veg])) if veg.any() else None for y, v in zip(years, stack, strict=True)
        },
        "vci_mean_by_year_vegetated": {str(y): _f(np.nanmean(v[veg])) for y, v in vc.items()},
        "interpretation_caveats": [
            "A significant NDVI decline is a screening signal, NOT a diagnosis of desertification.",
            "Alternative explanations: drought years at the end of the series, fallowing, crop changes, irrigation, bayoud disease or fire in palm groves, urban growth.",
            "Same spring window each year limits — but does not remove — phenology and crop-calendar effects.",
            "Only 9 annual points: low statistical power; Mann–Kendall here ignores serial correlation.",
            "Trends are assessed only where NDVI exceeded 0.2 in at least one year. The median NDVI of the remaining bare pixels (bare_soil_median_ndvi_by_year) is a control: a drift there would point to a sensor or processing artefact, not to vegetation.",
        ],
        "layers": {
            "sen_slope": f"land_degradation/{area}/sen_slope.tif",
            "trend_class": f"land_degradation/{area}/trend_class.tif",
        },
    }
    (out / "summary.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")
    return summary["area_km2"]


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("what", nargs="?", default="all", choices=["drought", "fire", "forecast", "land", "all"])
    args = ap.parse_args(argv)
    logging.basicConfig(level=logging.INFO)
    jobs = {"drought": drought, "fire": fire, "forecast": forecast, "land": land}
    for name, fn in jobs.items():
        if args.what in (name, "all"):
            try:
                print(name, fn())
            except FileNotFoundError as exc:
                print(name, "skipped — input missing:", exc)


if __name__ == "__main__":
    main()
