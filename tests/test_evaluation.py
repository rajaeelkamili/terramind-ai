import numpy as np

from ai_engine.evaluation import metrics, spatial_cv


def test_segmentation_metrics_known_values():
    t = np.array([1, 1, 0, 0])
    p = np.array([1, 0, 1, 0])
    m = metrics.segmentation_metrics(t, p)
    assert m["iou"] == round(1 / 3, 4)
    assert m["dice"] == 0.5
    assert m["precision"] == 0.5 and m["recall"] == 0.5


def test_classification_metrics_single_class_returns_none_auc():
    m = metrics.classification_metrics(np.zeros(10), np.linspace(0, 1, 10))
    assert m["roc_auc"] is None and m["pr_auc"] is None


def test_random_scores_have_pr_auc_near_prevalence():
    rng = np.random.default_rng(1)
    y = (rng.random(20000) < 0.05).astype(int)
    m = metrics.classification_metrics(y, rng.random(20000))
    assert abs(m["pr_auc"] - 0.05) < 0.01
    assert abs(m["roc_auc"] - 0.5) < 0.03


def test_calibration_of_perfectly_calibrated_scores():
    rng = np.random.default_rng(2)
    p = rng.random(50000)
    y = (rng.random(50000) < p).astype(int)
    assert metrics.calibration_bins(y, p)["ece"] < 0.02


def test_forecast_metrics_ignore_nan():
    m = metrics.forecast_metrics([1, 2, np.nan], [2, 2, 5])
    assert m["n"] == 2 and m["mae"] == 0.5 and m["bias"] == 0.5


def test_spatial_folds_have_no_block_leakage():
    shape = (60, 60)
    blocks = spatial_cv.block_ids(shape, 10).ravel()
    rng = np.random.default_rng(0)
    y = (rng.random(blocks.size) < 0.1).astype(int)
    seen = set()
    for tr, te in spatial_cv.spatial_folds(blocks, y, n_folds=5):
        assert not (set(blocks[tr]) & set(blocks[te])), "a block appears in train and test"
        assert len(te) > 0 and y[te].sum() > 0
        seen |= set(te.tolist())
    assert len(seen) == blocks.size


def test_balanced_subsample_keeps_positives():
    y = np.zeros(10000, int)
    y[:100] = 1
    idx = np.arange(10000)
    s = spatial_cv.balanced_subsample(idx, y, max_n=5000, neg_ratio=4)
    assert y[s].sum() == 100
    assert len(s) <= 5000
