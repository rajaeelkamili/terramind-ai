"""Spatial cross-validation.

Neighbouring pixels are strongly autocorrelated; random pixel splits leak information and inflate
scores. We split by square spatial blocks (default 5 km) and assign whole blocks to folds, balancing
positives across folds where possible (greedy assignment on positive counts).
"""

from __future__ import annotations

import numpy as np


def block_ids(shape: tuple[int, int], block_px: int) -> np.ndarray:
    h, w = shape
    rows = np.arange(h)[:, None] // block_px
    cols = np.arange(w)[None, :] // block_px
    nbc = int(np.ceil(w / block_px))
    return (rows * nbc + cols).astype(int)


def assign_block_folds(blocks: np.ndarray, y: np.ndarray, n_folds: int = 5, seed: int = 42) -> dict[int, int]:
    """Greedy balancing: blocks with most positives first, each to the fold with fewest positives."""
    rng = np.random.default_rng(seed)
    uniq = np.unique(blocks)
    pos = {b: int(y[blocks == b].sum()) for b in uniq}
    order = sorted(uniq, key=lambda b: (-pos[b], rng.random()))
    load_pos = np.zeros(n_folds)
    load_n = np.zeros(n_folds)
    counts = {b: int((blocks == b).sum()) for b in uniq}
    fold_of = {}
    for b in order:
        f = int(np.lexsort((load_n, load_pos))[0]) if pos[b] > 0 else int(np.argmin(load_n))
        fold_of[int(b)] = f
        load_pos[f] += pos[b]
        load_n[f] += counts[b]
    return fold_of


def spatial_folds(blocks: np.ndarray, y: np.ndarray, n_folds: int = 5, seed: int = 42):
    """Yield (train_idx, test_idx) over the flattened sample arrays."""
    fold_of = assign_block_folds(blocks, y, n_folds, seed)
    folds = np.array([fold_of[int(b)] for b in blocks])
    for k in range(n_folds):
        yield np.nonzero(folds != k)[0], np.nonzero(folds == k)[0]


def balanced_subsample(
    idx: np.ndarray, y: np.ndarray, max_n: int, neg_ratio: float = 4.0, seed: int = 0
) -> np.ndarray:
    """Training subsample: all positives (capped) + up to neg_ratio × negatives. Test sets are never subsampled."""
    rng = np.random.default_rng(seed)
    pos = idx[y[idx] == 1]
    neg = idx[y[idx] == 0]
    n_pos = min(len(pos), max_n // (1 + int(neg_ratio)))
    pos = rng.choice(pos, n_pos, replace=False) if len(pos) > n_pos else pos
    n_neg = min(len(neg), max(int(len(pos) * neg_ratio), min(len(neg), 2000)), max_n - len(pos))
    neg = rng.choice(neg, n_neg, replace=False)
    out = np.concatenate([pos, neg])
    rng.shuffle(out)
    return out
