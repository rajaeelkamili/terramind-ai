"""Flood susceptibility experiments: modality ablation + fusion-strategy comparison with spatial CV.

Research question: does adding modalities improve the estimation of where an observed event inundated
land, when evaluated on spatially held-out blocks? We do not assume it does — we measure it.

Outputs (``<artifacts>/flood/<area>/``):
  report.json                   all metrics, configs, fold details, importances, limitations
  susceptibility_oof.tif        out-of-fold probability map (each pixel predicted by a model that never saw its block)
  model_full_xgb.json           final XGBoost model on all modalities (for point inspection / SHAP)
"""

from __future__ import annotations

import argparse
import json
import logging
import time
from pathlib import Path

import numpy as np
from scipy.stats import rankdata

from data_engineering import artifacts_dir
from data_engineering.geospatial.raster import write_cog

from ..common.tracking import Run
from ..evaluation.metrics import best_f1_threshold, calibration_bins, classification_metrics
from ..evaluation.spatial_cv import balanced_subsample, block_ids, spatial_folds
from ..multimodal.fusion import AttentionFusionNet, EarlyFusion, FeatureFusionNet, LateFusion
from .dataset import FloodStack, load_stack

log = logging.getLogger("terramind.flood.experiment")

ABLATIONS = [
    ("satellite", ["satellite"]),
    ("satellite+meteorological", ["satellite", "meteorological"]),
    ("satellite+meteorological+geospatial", ["satellite", "meteorological", "geospatial"]),
    ("full (+historical)", ["satellite", "meteorological", "geospatial", "historical"]),
    ("geospatial only", ["geospatial"]),
    ("meteorological only", ["meteorological"]),
]

LIMITATIONS = [
    "Labels are weak labels: post-event Sentinel-2 MNDWI water minus pre-event water — not manual annotations.",
    "One event in one study area: results measure within-area spatial generalisation, not transfer to other basins or events.",
    "Meteorological inputs (NASA POWER ~50 km, CHIRPS ~5 km) are coarse relative to the 100 m grid; smooth fields can act as location proxies.",
    "Ephemeral water may have receded or evaporated before the post-event acquisition; flooded pixels under cloud are excluded.",
    "Probabilities express susceptibility to inundation under this event's forcing; they are not a forecast of a future flood.",
    "HAND is approximated with Euclidean distance to the nearest drainage cell, not flow-path distance.",
]


def _fold_eval(stack: FloodStack, factory, modalities, mask, y, blocks, n_folds, max_train, seed):
    X_all = stack.modal_inputs(modalities, mask)
    oof = np.full(len(y), np.nan, dtype="float64")
    fold_metrics = []
    extras = []
    for k, (tr, te) in enumerate(spatial_folds(blocks, y, n_folds, seed)):
        rng = np.random.default_rng(seed + k)
        # Hold out ~20% of the training-fold pixels at their natural prevalence for threshold selection,
        # fit on a class-rebalanced subsample of the rest, then refit on the full rebalanced subsample.
        val_mask = rng.random(len(tr)) < 0.2
        tr_fit, tr_val = tr[~val_mask], tr[val_mask]
        val_idx = rng.choice(tr_val, min(len(tr_val), 40000), replace=False)
        fit_idx = balanced_subsample(tr_fit, y, max_train, seed=seed + k)
        model = factory(modalities)
        model.fit({m: X_all[m][fit_idx] for m in modalities}, y[fit_idx])
        thr = best_f1_threshold(y[val_idx], model.predict_proba({m: X_all[m][val_idx] for m in modalities}))
        sub = balanced_subsample(tr, y, max_train, seed=seed + k)
        model = factory(modalities)
        model.fit({m: X_all[m][sub] for m in modalities}, y[sub])
        p = model.predict_proba({m: X_all[m][te] for m in modalities})
        oof[te] = p
        fm = classification_metrics(y[te], p, thr)
        fm["fold"] = k
        fold_metrics.append(fm)
        w = getattr(model, "modality_weights", lambda: None)()
        if w:
            extras.append(w)
    return oof, fold_metrics, extras


def _summarise(y, oof, folds, extras=None):
    pooled = classification_metrics(y, oof, float(np.median([f["threshold"] for f in folds])))
    keys = ("f1", "precision", "recall", "roc_auc", "pr_auc", "brier", "iou")
    spread = {
        k: {
            "mean": round(float(np.nanmean([f[k] for f in folds if f[k] is not None])), 4),
            "std": round(float(np.nanstd([f[k] for f in folds if f[k] is not None])), 4),
        }
        for k in keys
    }
    out = {
        "pooled_oof": pooled,
        "fold_mean_std": spread,
        "folds": folds,
        "calibration": calibration_bins(y, oof),
    }
    if extras:
        out["modality_weights"] = {m: round(float(np.mean([e[m] for e in extras])), 4) for m in extras[0]}
    return out


def run(
    area: str,
    n_folds: int = 5,
    block_km: float = 5.0,
    max_train: int = 60000,
    seed: int = 42,
    quick: bool = False,
    root: Path | None = None,
) -> dict:
    t0 = time.time()
    stack = load_stack(area, root)
    mask = stack.valid_mask()
    y = stack.layers["flood_label"][mask].astype(int)
    if y.sum() < 50:
        raise RuntimeError(f"only {int(y.sum())} positive pixels — not enough for a meaningful experiment")
    block_px = max(4, int(round(block_km * 1000 / stack.grid.res)))
    blocks = block_ids(stack.grid.shape, block_px)[mask]
    avail = stack.available_modalities()
    out_dir = artifacts_dir() / "flood" / area
    out_dir.mkdir(parents=True, exist_ok=True)
    run_ = Run(
        "flood_susceptibility",
        f"{area}-ablation",
        params=dict(
            area=area, n_folds=n_folds, block_km=block_km, max_train=max_train, seed=seed, origin=stack.origin
        ),
    )

    results: dict = {"ablation": {}, "fusion": {}, "baselines": {}}

    # 0. zero-training topographic heuristic: lower height-above-drainage + flatter = more susceptible
    if "height_above_drainage_m" in stack.layers:
        hand = stack.layers["height_above_drainage_m"][mask]
        slope = stack.layers.get("slope_deg", np.zeros_like(stack.layers["height_above_drainage_m"]))[mask]
        score = 1 - (
            rankdata(np.nan_to_num(hand, nan=np.nanmax(hand))) + rankdata(np.nan_to_num(slope, nan=90))
        ) / (2 * len(hand))
        folds = [
            {**classification_metrics(y[te], score[te], 0.95), "fold": k}
            for k, (_, te) in enumerate(spatial_folds(blocks, y, n_folds, seed))
        ]
        results["baselines"]["topographic_heuristic"] = _summarise(y, score, folds) | {
            "note": "rank score, not a calibrated probability; Brier not meaningful"
        }

    ablations = [(n, m) for n, m in ABLATIONS if all(x in avail for x in m)]
    models = {
        "logistic_regression": lambda mods: EarlyFusion(mods, "logreg", seed),
        "xgboost": lambda mods: EarlyFusion(mods, "xgb", seed),
    }
    if quick:
        ablations = ablations[:2]
    for name, mods in ablations:
        results["ablation"][name] = {"modalities": mods}
        for mname, fac in models.items():
            log.info("ablation %-40s %s", name, mname)
            oof, folds, _ = _fold_eval(stack, fac, mods, mask, y, blocks, n_folds, max_train, seed)
            results["ablation"][name][mname] = _summarise(y, oof, folds)
            run_.log_metrics(f"ablation/{name}/{mname}", results["ablation"][name][mname]["pooled_oof"])

    # Fusion strategies on all available modalities
    full = [m for m in ("satellite", "meteorological", "geospatial", "historical") if m in avail]
    fusion = {
        "early (XGBoost)": lambda mods: EarlyFusion(mods, "xgb", seed),
        "late (mean)": lambda mods: LateFusion(mods, "xgb", "mean", seed),
        "late (stacking)": lambda mods: LateFusion(mods, "xgb", "stacking", seed),
        "feature-level (neural)": lambda mods: FeatureFusionNet(mods, seed=seed, epochs=6 if quick else 12),
        "attention (neural)": lambda mods: AttentionFusionNet(mods, seed=seed, epochs=6 if quick else 12),
    }
    if quick:
        fusion = dict(list(fusion.items())[:2])
    oof_maps = {}
    for fname, fac in fusion.items():
        log.info("fusion %s", fname)
        oof, folds, extras = _fold_eval(stack, fac, full, mask, y, blocks, n_folds, max_train, seed)
        results["fusion"][fname] = _summarise(y, oof, folds, extras) | {"modalities": full}
        run_.log_metrics(f"fusion/{fname}", results["fusion"][fname]["pooled_oof"])
        oof_maps[fname] = oof

    # Out-of-fold susceptibility map from the early-fusion XGBoost
    prob = np.full(stack.grid.shape, np.nan, dtype="float32")
    prob[mask] = oof_maps["early (XGBoost)"]
    tif = write_cog(
        out_dir / "susceptibility_oof.tif",
        prob,
        stack.grid,
        tags={
            "layer": "flood_susceptibility_oof",
            "origin": "model" if stack.origin == "real" else "synthetic",
            "run_id": run_.id,
        },
    )
    run_.log_artifact(tif)

    # Final model on all data → global SHAP importance (TreeSHAP via XGBoost pred_contribs)
    from xgboost import DMatrix

    X_full = stack.modal_inputs(full, mask)
    sub = balanced_subsample(np.arange(len(y)), y, max_train, seed=seed)
    final = EarlyFusion(full, "xgb", seed).fit({m: X_full[m][sub] for m in full}, y[sub])
    feat_names = [f for m in full for f in stack.features(m)]
    final.model.get_booster().feature_names = feat_names
    final.model.save_model(out_dir / "model_full_xgb.json")
    rng = np.random.default_rng(seed)
    shap_idx = rng.choice(len(y), min(8000, len(y)), replace=False)
    Xs = np.concatenate([X_full[m][shap_idx] for m in full], axis=1)
    contribs = final.model.get_booster().predict(DMatrix(Xs, feature_names=feat_names), pred_contribs=True)[
        :, :-1
    ]
    imp = np.abs(contribs).mean(0)
    importance = sorted(
        (
            {"feature": f, "modality": stack.modality_of[f], "mean_abs_shap": round(float(v), 5)}
            for f, v in zip(feat_names, imp, strict=True)
        ),
        key=lambda d: -d["mean_abs_shap"],
    )
    by_mod = {
        m: round(float(sum(d["mean_abs_shap"] for d in importance if d["modality"] == m)), 5) for m in full
    }

    report = {
        "area": area,
        "origin": stack.origin,
        "run_id": run_.id,
        "task": "Flood susceptibility (where did this event inundate land?) — not a forecast",
        "label_definition": "post-event Sentinel-2 MNDWI>0 AND NOT pre-event MNDWI>0 (weak label)"
        if stack.origin == "real"
        else "SYNTHETIC rule-based label",
        "data": {
            "valid_pixels": int(mask.sum()),
            "positive_pixels": int(y.sum()),
            "prevalence": round(float(y.mean()), 5),
            "grid": stack.grid.to_dict(),
            "features": {m: stack.features(m) for m in avail},
        },
        "validation": {
            "scheme": "spatial block K-fold",
            "block_km": block_km,
            "n_folds": n_folds,
            "train_subsample_max": max_train,
            "threshold": "max-F1 on a natural-prevalence validation sample (20% of training-fold pixels, held out from fitting; never the test fold)",
        },
        **results,
        "explainability": {
            "method": "TreeSHAP (XGBoost pred_contribs) on 8,000 random valid pixels",
            "feature_importance": importance,
            "modality_importance": by_mod,
        },
        "artifacts": {
            "susceptibility_oof": str(tif.relative_to(artifacts_dir())),
            "model": f"flood/{area}/model_full_xgb.json",
        },
        "model": {"name": "flood-susceptibility-xgb", "features": feat_names, "modalities": full},
        "limitations": LIMITATIONS
        if stack.origin == "real"
        else ["SYNTHETIC data — metrics only demonstrate that the pipeline runs."],
        "runtime_s": round(time.time() - t0, 1),
    }
    (out_dir / "report.json").write_text(json.dumps(report, indent=2, default=float), encoding="utf-8")
    run_.log_artifact(out_dir / "report.json")
    run_.log_metrics("modality_importance", by_mod)
    run_.finish()
    return report


def block_sensitivity(
    area: str,
    blocks_km=(5.0, 10.0, 20.0),
    n_folds: int = 5,
    max_train: int = 60000,
    seed: int = 42,
    root: Path | None = None,
) -> dict:
    """How much does the score depend on the spatial-CV block size? Rising block size removes more of the
    spatial autocorrelation between training and test land; a large drop reveals location-driven optimism."""
    stack = load_stack(area, root)
    mask = stack.valid_mask()
    y = stack.layers["flood_label"][mask].astype(int)
    avail = stack.available_modalities()
    configs = [(n, m) for n, m in ABLATIONS if all(x in avail for x in m)]
    fac = lambda mods: EarlyFusion(mods, "xgb", seed)  # noqa: E731
    out: dict = {"model": "XGBoost early fusion", "n_folds": n_folds, "results": {}}
    for bkm in blocks_km:
        block_px = max(4, int(round(bkm * 1000 / stack.grid.res)))
        blocks = block_ids(stack.grid.shape, block_px)[mask]
        out["results"][f"{bkm:g} km"] = {}
        for name, mods in configs:
            log.info("sensitivity %s km %s", bkm, name)
            oof, folds, _ = _fold_eval(stack, fac, mods, mask, y, blocks, n_folds, max_train, seed)
            summ = _summarise(y, oof, folds)
            out["results"][f"{bkm:g} km"][name] = {
                "pr_auc": summ["pooled_oof"]["pr_auc"],
                "pr_auc_fold_std": summ["fold_mean_std"]["pr_auc"]["std"],
                "roc_auc": summ["pooled_oof"]["roc_auc"],
                "f1": summ["pooled_oof"]["f1"],
                "iou": summ["pooled_oof"]["iou"],
            }
    rp = artifacts_dir() / "flood" / area / "report.json"
    if rp.exists():
        rep = json.loads(rp.read_text(encoding="utf-8"))
        rep["block_size_sensitivity"] = out
        rp.write_text(json.dumps(rep, indent=2, default=float), encoding="utf-8")
    return out


def main(argv=None) -> None:
    ap = argparse.ArgumentParser(description="Run flood ablation/fusion experiments")
    ap.add_argument("--area", default="iriqui_2024")
    ap.add_argument("--quick", action="store_true", help="fewer configs (CI smoke test)")
    ap.add_argument("--folds", type=int, default=5)
    ap.add_argument(
        "--sensitivity",
        action="store_true",
        help="only run the block-size sensitivity test (adds to report.json)",
    )
    args = ap.parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    if args.sensitivity:
        print(json.dumps(block_sensitivity(args.area, n_folds=args.folds), indent=1))
        return
    rep = run(args.area, n_folds=args.folds, quick=args.quick)
    rows = []
    for name, r in rep["ablation"].items():
        for mname in ("logistic_regression", "xgboost"):
            if mname in r:
                p = r[mname]["pooled_oof"]
                rows.append(
                    f"{name:42s} {mname:20s} PR-AUC {p['pr_auc']}  ROC-AUC {p['roc_auc']}  F1 {p['f1']}  Brier {p['brier']}"
                )
    for name, r in rep["fusion"].items():
        p = r["pooled_oof"]
        rows.append(
            f"FUSION {name:35s} PR-AUC {p['pr_auc']}  ROC-AUC {p['roc_auc']}  F1 {p['f1']}  Brier {p['brier']}"
        )
    print("\n".join(rows))


if __name__ == "__main__":
    main()
