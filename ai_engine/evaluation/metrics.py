"""Evaluation metrics for segmentation, classification, probability reliability and forecasting."""

from __future__ import annotations

import numpy as np
from sklearn.metrics import (
    average_precision_score,
    brier_score_loss,
    f1_score,
    precision_score,
    recall_score,
    roc_auc_score,
)


def _r(x: float | None) -> float | None:
    return None if x is None or not np.isfinite(x) else round(float(x), 4)


def segmentation_metrics(y_true: np.ndarray, y_pred: np.ndarray) -> dict:
    t = np.asarray(y_true).astype(bool).ravel()
    p = np.asarray(y_pred).astype(bool).ravel()
    tp = np.sum(t & p)
    fp = np.sum(~t & p)
    fn = np.sum(t & ~p)
    return {
        "iou": _r(tp / (tp + fp + fn)) if (tp + fp + fn) else None,
        "dice": _r(2 * tp / (2 * tp + fp + fn)) if (tp + fp + fn) else None,
        "precision": _r(tp / (tp + fp)) if (tp + fp) else None,
        "recall": _r(tp / (tp + fn)) if (tp + fn) else None,
    }


def best_f1_threshold(y_true: np.ndarray, prob: np.ndarray) -> float:
    """Threshold maximising F1 — must be chosen on training/validation data, never on the test fold."""
    qs = np.unique(np.quantile(prob, np.linspace(0.5, 0.999, 120)))
    best, thr = -1.0, 0.5
    for q in qs:
        f = f1_score(y_true, prob >= q, zero_division=0)
        if f > best:
            best, thr = f, float(q)
    return thr


def calibration_bins(y_true: np.ndarray, prob: np.ndarray, n_bins: int = 10) -> dict:
    edges = np.linspace(0, 1, n_bins + 1)
    idx = np.clip(np.digitize(prob, edges) - 1, 0, n_bins - 1)
    bins = []
    ece = 0.0
    for b in range(n_bins):
        m = idx == b
        if not m.any():
            continue
        conf, acc = float(prob[m].mean()), float(y_true[m].mean())
        ece += m.mean() * abs(conf - acc)
        bins.append(
            {
                "bin": b,
                "mean_predicted": round(conf, 4),
                "observed_frequency": round(acc, 4),
                "count": int(m.sum()),
            }
        )
    return {"bins": bins, "ece": round(float(ece), 4)}


def classification_metrics(y_true: np.ndarray, prob: np.ndarray, threshold: float = 0.5) -> dict:
    y = np.asarray(y_true).astype(int)
    p = np.clip(np.asarray(prob, dtype="float64"), 0, 1)
    pred = p >= threshold
    single_class = len(np.unique(y)) < 2
    out = {
        "n": int(len(y)),
        "prevalence": _r(y.mean()),
        "threshold": _r(threshold),
        "precision": _r(precision_score(y, pred, zero_division=0)),
        "recall": _r(recall_score(y, pred, zero_division=0)),
        "f1": _r(f1_score(y, pred, zero_division=0)),
        "roc_auc": None if single_class else _r(roc_auc_score(y, p)),
        "pr_auc": None if single_class else _r(average_precision_score(y, p)),
        "brier": _r(brier_score_loss(y, p)),
        "iou": segmentation_metrics(y, pred)["iou"],
    }
    return out


def forecast_metrics(y_true, y_pred) -> dict:
    t, p = np.asarray(y_true, float), np.asarray(y_pred, float)
    m = np.isfinite(t) & np.isfinite(p)
    e = p[m] - t[m]
    return {
        "n": int(m.sum()),
        "mae": _r(np.mean(np.abs(e))),
        "rmse": _r(np.sqrt(np.mean(e**2))),
        "bias": _r(np.mean(e)),
    }
