"""Read-side analytics services: flood reports & point inspection, regional drought/fire, land degradation."""

from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path

import numpy as np

from data_engineering.geospatial.raster import lonlat_to_pixel

from ..core.config import get_settings


class NotAvailable(LookupError):
    """The requested analysis has not been produced yet (pipeline/experiment not run)."""


def _json(path: Path):
    if not path.exists():
        raise NotAvailable(f"{path.parent.name}/{path.name}")
    return json.loads(path.read_text(encoding="utf-8"))


# ------------------------------------------------------------------------------------------ flood
def flood_areas() -> list[dict]:
    s = get_settings()
    out = []
    for man_p in sorted((s.data_dir / "flood").glob("*/manifest.json")):
        m = json.loads(man_p.read_text(encoding="utf-8"))
        key = m["area"]["key"]
        rep_p = s.artifacts_dir / "flood" / key / "report.json"
        out.append({
            "key": key, "name": m["area"]["name"], "event": m["area"].get("event"), "event_date": m["area"].get("event_date"),
            "bbox": m["area"]["bbox"], "bounds_wgs84": m["bounds_wgs84"], "origin": m.get("origin", "real"),
            "resolution_m": m["grid"]["transform"][0], "steps": {k: v.get("status") for k, v in m["steps"].items()},
            "has_model": rep_p.exists(), "created_at": m["created_at"], "references": m["area"].get("references", []),
        })
    return out


def flood_manifest(area: str) -> dict:
    return _json(get_settings().data_dir / "flood" / area / "manifest.json")


def flood_report(area: str) -> dict:
    return _json(get_settings().artifacts_dir / "flood" / area / "report.json")


@lru_cache(maxsize=4)
def _stack(area: str, mtime: float):
    from ai_engine.flood.dataset import load_stack

    return load_stack(area)


@lru_cache(maxsize=4)
def _booster(path: str, mtime: float):
    from xgboost import Booster

    b = Booster()
    b.load_model(path)
    return b


def flood_inspect(area: str, lon: float, lat: float) -> dict:
    s = get_settings()
    root = s.data_dir / "flood" / area
    if not (root / "stack.npz").exists():
        raise NotAvailable(f"flood stack for {area}")
    st = _stack(area, (root / "stack.npz").stat().st_mtime)
    px = lonlat_to_pixel(st.grid, lon, lat)
    if px is None:
        return {"inside": False}
    r, c = px

    def val(name):
        a = st.layers.get(name)
        if a is None:
            return None
        v = float(a[r, c])
        return round(v, 4) if np.isfinite(v) else None

    out: dict = {
        "inside": True, "lon": lon, "lat": lat, "pixel": {"row": r, "col": c, "size_m": st.grid.res}, "origin": st.origin,
        "observations": {"post_event_water": val("post_water"), "pre_event_water": val("pre_water"), "newly_inundated": val("flood_label"),
                         "post_event_sar_water": val("post_s1_water"), "landcover_code": val("landcover_code")},
        "inputs": {m: {f: val(f) for f in st.features(m)} for m in st.available_modalities()},
    }
    missing = [f"{m}.{k}" for m, d in out["inputs"].items() for k, v in d.items() if v is None]
    out["missing_inputs"] = missing
    sus_p = s.artifacts_dir / "flood" / area / "susceptibility_oof.tif"
    model_p = s.artifacts_dir / "flood" / area / "model_full_xgb.json"
    if model_p.exists():
        from xgboost import DMatrix

        rep = flood_report(area)
        feats = rep["model"]["features"]
        x = np.array([[st.layers[f][r, c] for f in feats]], dtype="float32")
        bst = _booster(str(model_p), model_p.stat().st_mtime)
        dm = DMatrix(x, feature_names=feats)
        contrib = bst.predict(dm, pred_contribs=True)[0]
        prob = float(bst.predict(dm)[0])
        contribs = sorted(({"feature": f, "modality": st.modality_of.get(f), "value": None if not np.isfinite(x[0, i]) else round(float(x[0, i]), 4),
                            "shap_logit": round(float(contrib[i]), 4)} for i, f in enumerate(feats)), key=lambda d: -abs(d["shap_logit"]))
        out["model"] = {
            "model_version": f"flood-susceptibility-xgb@{area}", "run_id": rep["run_id"],
            "in_sample_probability": round(prob, 4),
            "out_of_fold_probability": None,
            "base_logit": round(float(contrib[-1]), 4),
            "top_contributions": contribs[:8],
            "note": "SHAP values are contributions to the log-odds of the final model. The in-sample probability comes from a model that saw this "
                    "area during training; the out-of-fold probability is the validated estimate.",
        }
        if sus_p.exists():
            import rasterio

            with rasterio.open(sus_p) as ds:
                v = float(ds.read(1, window=((r, r + 1), (c, c + 1)))[0, 0])
            out["model"]["out_of_fold_probability"] = round(v, 4) if np.isfinite(v) else None
    return out


# ------------------------------------------------------------------------------------------ regional
def drought() -> dict:
    return _json(get_settings().artifacts_dir / "regional" / "drought.json")


def fire() -> dict:
    return _json(get_settings().artifacts_dir / "regional" / "fire.json")


def forecast() -> dict:
    return _json(get_settings().artifacts_dir / "regional" / "forecast.json")


def firms_geojson() -> dict:
    return _json(get_settings().data_dir / "regions" / "firms_recent.geojson")


def regions_geojson() -> dict:
    return _json(get_settings().data_dir / "regions" / "morocco_adm1.geojson")


@lru_cache(maxsize=2)
def _region_names(mtime: float) -> dict[str, str]:
    out = {}
    for f in regions_geojson()["features"]:
        p = f.get("properties") or {}
        if p.get("region_id"):
            out[p["region_id"]] = p.get("name") or p.get("shapeName") or p["region_id"]
    return out


def region_name(region_id: str) -> str:
    """Official ADM1 name (accents included) for a region slug; falls back to the slug."""
    path = get_settings().data_dir / "regions" / "morocco_adm1.geojson"
    if not path.exists():
        return region_id
    return _region_names(path.stat().st_mtime).get(region_id, region_id)


def land(area: str | None = None) -> list[dict] | dict:
    root = get_settings().artifacts_dir / "land_degradation"
    if area:
        return _json(root / area / "summary.json")
    return [json.loads(p.read_text(encoding="utf-8")) | {"key": p.parent.name} for p in sorted(root.glob("*/summary.json"))]
