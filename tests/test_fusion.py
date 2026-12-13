import numpy as np
import pytest

from ai_engine.multimodal.fusion import AttentionFusionNet, EarlyFusion, LateFusion


def _data(n=3000, seed=0):
    rng = np.random.default_rng(seed)
    a = rng.normal(size=(n, 3))
    b = rng.normal(size=(n, 2))
    logit = 1.5 * a[:, 0] + 1.0 * b[:, 0] - 2
    y = (rng.random(n) < 1 / (1 + np.exp(-logit))).astype(int)
    return {"satellite": a.astype("float32"), "meteorological": b.astype("float32")}, y


@pytest.mark.parametrize("model", [EarlyFusion(["satellite", "meteorological"], base="logreg"),
                                   LateFusion(["satellite", "meteorological"], base="logreg", combiner="mean"),
                                   LateFusion(["satellite", "meteorological"], base="logreg", combiner="stacking")])
def test_fusion_models_produce_valid_probabilities(model):
    X, y = _data()
    p = model.fit(X, y).predict_proba(X)
    assert p.shape == y.shape and np.all((p >= 0) & (p <= 1))
    from sklearn.metrics import roc_auc_score

    assert roc_auc_score(y, p) > 0.75


def test_late_fusion_tolerates_a_missing_modality():
    X, y = _data()
    m = LateFusion(["satellite", "meteorological"], base="logreg", combiner="mean").fit(X, y)
    Xm = {k: v.copy() for k, v in X.items()}
    Xm["meteorological"][:100] = np.nan
    p = m.predict_proba(Xm)
    assert np.all(np.isfinite(p))


def test_attention_fusion_masks_missing_modality():
    pytest.importorskip("torch")
    X, y = _data(2000)
    m = AttentionFusionNet(["satellite", "meteorological"], epochs=3).fit(X, y)
    Xm = {k: v.copy() for k, v in X.items()}
    Xm["meteorological"][:50] = np.nan
    p = m.predict_proba(Xm)
    assert np.all(np.isfinite(p)) and np.all((p >= 0) & (p <= 1))
    w = m.modality_weights()
    assert set(w) == {"satellite", "meteorological"}
