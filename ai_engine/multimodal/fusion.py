"""Multimodal fusion strategies with a common interface.

All models consume ``X: dict[modality -> (n, d_m) float array]`` so each risk module chooses the
modalities that are scientifically appropriate for it, and ablations simply pass a subset.

* :class:`EarlyFusion`        concatenate raw features of all modalities → one classifier
* :class:`LateFusion`         one classifier per modality → average or stacked (meta-learner) probabilities;
                              gracefully ignores modalities missing for a sample
* :class:`FeatureFusionNet`   per-modality neural encoders → concatenated embeddings → head (intermediate fusion)
* :class:`AttentionFusionNet` per-modality encoders → learned, sample-wise attention weights over modalities;
                              the average weights are reported as a modality-reliance diagnostic
"""

from __future__ import annotations

import logging
from dataclasses import dataclass, field
from typing import ClassVar

import numpy as np
from sklearn.ensemble import RandomForestClassifier
from sklearn.impute import SimpleImputer
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import StratifiedKFold
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

log = logging.getLogger("terramind.fusion")

Modal = dict[str, np.ndarray]


def make_base(kind: str, seed: int = 0, pos_weight: float = 1.0):
    if kind == "logreg":
        return make_pipeline(
            SimpleImputer(strategy="median"), StandardScaler(), LogisticRegression(max_iter=2000)
        )
    if kind == "rf":
        return make_pipeline(
            SimpleImputer(strategy="median"),
            RandomForestClassifier(n_estimators=200, min_samples_leaf=5, n_jobs=-1, random_state=seed),
        )
    if kind == "xgb":
        from xgboost import XGBClassifier

        return XGBClassifier(
            n_estimators=300,
            max_depth=6,
            learning_rate=0.08,
            subsample=0.8,
            colsample_bytree=0.8,
            min_child_weight=3,
            reg_lambda=1.0,
            tree_method="hist",
            n_jobs=4,
            random_state=seed,
            eval_metric="logloss",
        )
    raise ValueError(f"unknown base model {kind}")


def concat(X: Modal, modalities: list[str]) -> np.ndarray:
    return np.concatenate([X[m] for m in modalities], axis=1).astype("float32")


@dataclass
class EarlyFusion:
    modalities: list[str]
    base: str = "xgb"
    seed: int = 0
    model: object = None

    name: ClassVar[str] = "early"

    def fit(self, X: Modal, y: np.ndarray):
        self.model = make_base(self.base, self.seed)
        self.model.fit(concat(X, self.modalities), y)
        return self

    def predict_proba(self, X: Modal) -> np.ndarray:
        return self.model.predict_proba(concat(X, self.modalities))[:, 1]


@dataclass
class LateFusion:
    modalities: list[str]
    base: str = "xgb"
    combiner: str = "mean"  # mean | stacking
    seed: int = 0
    models: dict = field(default_factory=dict)
    meta: object = None

    @property
    def name(self) -> str:
        return f"late_{self.combiner}"

    def _per_modality(self, X: Modal) -> np.ndarray:
        cols = []
        for m in self.modalities:
            p = self.models[m].predict_proba(X[m])[:, 1]
            missing = ~np.isfinite(X[m]).any(axis=1)  # modality entirely absent for that sample
            p[missing] = np.nan
            cols.append(p)
        return np.column_stack(cols)

    def fit(self, X: Modal, y: np.ndarray):
        for m in self.modalities:
            self.models[m] = make_base(self.base, self.seed).fit(X[m], y)
        if self.combiner == "stacking":
            oof = np.zeros((len(y), len(self.modalities)))
            skf = StratifiedKFold(3, shuffle=True, random_state=self.seed)
            for tr, te in skf.split(np.zeros(len(y)), y):
                for j, m in enumerate(self.modalities):
                    oof[te, j] = (
                        make_base(self.base, self.seed).fit(X[m][tr], y[tr]).predict_proba(X[m][te])[:, 1]
                    )
            self.meta = LogisticRegression(max_iter=1000).fit(oof, y)
        return self

    def predict_proba(self, X: Modal) -> np.ndarray:
        P = self._per_modality(X)
        if self.combiner == "stacking":
            col_means = np.nanmean(P, axis=0)
            P = np.where(np.isfinite(P), P, col_means)
            return self.meta.predict_proba(P)[:, 1]
        return np.nanmean(P, axis=1)

    def modality_weights(self) -> dict[str, float] | None:
        if self.combiner != "stacking" or self.meta is None:
            return {m: round(1 / len(self.modalities), 4) for m in self.modalities}
        w = self.meta.coef_[0]
        return {m: round(float(v), 4) for m, v in zip(self.modalities, w, strict=True)}


# ---------------------------------------------------------------------------- neural fusion
class _Prep:
    """Median imputation + standardisation per modality, fitted on training data only."""

    def fit(self, X: Modal, modalities):
        self.stats = {}
        for m in modalities:
            a = X[m]
            med = np.nanmedian(a, axis=0)
            med = np.where(np.isfinite(med), med, 0)
            filled = np.where(np.isfinite(a), a, med)
            self.stats[m] = (med, filled.mean(0), filled.std(0) + 1e-6)
        return self

    def transform(self, X: Modal, modalities):
        out = {}
        for m in modalities:
            med, mu, sd = self.stats[m]
            a = X[m]
            present = np.isfinite(a).any(axis=1).astype("float32")
            out[m] = (((np.where(np.isfinite(a), a, med)) - mu) / sd).astype("float32"), present
        return out


def _torch():
    import torch
    from torch import nn

    return torch, nn


@dataclass
class _NeuralFusion:
    modalities: list[str]
    emb: int = 16
    epochs: int = 12
    lr: float = 2e-3
    batch: int = 1024
    seed: int = 0
    attention: bool = False

    def _build(self, dims):
        torch, nn = _torch()
        emb = self.emb
        attention = self.attention
        mods = self.modalities

        class Net(nn.Module):
            def __init__(self):
                super().__init__()
                self.enc = nn.ModuleDict(
                    {
                        m: nn.Sequential(nn.Linear(dims[m], 32), nn.ReLU(), nn.Linear(32, emb), nn.ReLU())
                        for m in mods
                    }
                )
                if attention:
                    self.score = nn.Sequential(nn.Linear(emb, 16), nn.Tanh(), nn.Linear(16, 1))
                    self.head = nn.Sequential(nn.Linear(emb, 16), nn.ReLU(), nn.Linear(16, 1))
                else:
                    self.head = nn.Sequential(nn.Linear(emb * len(mods), 32), nn.ReLU(), nn.Linear(32, 1))

            def forward(self, xs, present):
                zs = [self.enc[m](xs[m]) for m in mods]
                if not attention:
                    return self.head(torch.cat(zs, dim=1)).squeeze(1), None
                Z = torch.stack(zs, dim=1)  # (n, M, emb)
                s = self.score(Z).squeeze(2)  # (n, M)
                s = s.masked_fill(present < 0.5, -1e9)  # missing modality → zero attention
                a = torch.softmax(s, dim=1)
                fused = (a.unsqueeze(2) * Z).sum(1)
                return self.head(fused).squeeze(1), a

        return Net()

    def fit(self, X: Modal, y: np.ndarray):
        torch, nn = _torch()
        torch.manual_seed(self.seed)
        self.prep = _Prep().fit(X, self.modalities)
        T = self.prep.transform(X, self.modalities)
        dims = {m: T[m][0].shape[1] for m in self.modalities}
        self.net = self._build(dims)
        xs = {m: torch.from_numpy(T[m][0]) for m in self.modalities}
        pres = torch.from_numpy(np.column_stack([T[m][1] for m in self.modalities]))
        yt = torch.from_numpy(y.astype("float32"))
        pw = torch.tensor(max(1.0, (len(y) - y.sum()) / max(y.sum(), 1)) ** 0.5)
        opt = torch.optim.Adam(self.net.parameters(), lr=self.lr, weight_decay=1e-5)
        loss_fn = nn.BCEWithLogitsLoss(pos_weight=pw)
        n = len(y)
        g = torch.Generator().manual_seed(self.seed)
        self.net.train()
        for _ in range(self.epochs):
            perm = torch.randperm(n, generator=g)
            for i in range(0, n, self.batch):
                b = perm[i : i + self.batch]
                logit, _ = self.net({m: xs[m][b] for m in self.modalities}, pres[b])
                loss = loss_fn(logit, yt[b])
                opt.zero_grad()
                loss.backward()
                opt.step()
        # calibrate the pos_weight-shifted logits back to probabilities with Platt scaling on training data
        raw, _ = self._forward(X)
        self.platt = LogisticRegression(max_iter=1000).fit(raw.reshape(-1, 1), y)
        return self

    def _forward(self, X: Modal):
        torch, _ = _torch()
        T = self.prep.transform(X, self.modalities)
        self.net.eval()
        with torch.no_grad():
            logits, att = self.net(
                {m: torch.from_numpy(T[m][0]) for m in self.modalities},
                torch.from_numpy(np.column_stack([T[m][1] for m in self.modalities])),
            )
        return logits.numpy(), (att.numpy() if att is not None else None)

    def predict_proba(self, X: Modal) -> np.ndarray:
        raw, att = self._forward(X)
        self.last_attention = att
        return self.platt.predict_proba(raw.reshape(-1, 1))[:, 1]

    def modality_weights(self) -> dict[str, float] | None:
        att = getattr(self, "last_attention", None)
        if att is None:
            return None
        return {m: round(float(v), 4) for m, v in zip(self.modalities, att.mean(0), strict=True)}


class FeatureFusionNet(_NeuralFusion):
    name = "feature_level"

    def __init__(self, modalities, **kw):
        super().__init__(modalities, attention=False, **kw)


class AttentionFusionNet(_NeuralFusion):
    name = "attention"

    def __init__(self, modalities, **kw):
        super().__init__(modalities, attention=True, **kw)
