"""Terrain derivatives from a DEM on a metric grid.

* slope / aspect — Horn-like central differences (degrees)
* depression filling — priority-flood (Barnes et al., 2014) with an epsilon gradient
* D8 flow direction and flow accumulation (O'Callaghan & Mark, 1984)
* drainage network — cells whose contributing area exceeds a threshold
* distance to drainage and relative elevation above the nearest drainage cell
  (a Euclidean approximation of HAND; true HAND follows flow paths — documented limitation)
"""

from __future__ import annotations

import heapq

import numpy as np
from scipy import ndimage

# D8 neighbour offsets (row, col) and distances in pixel units
_OFFS = [(-1, -1), (-1, 0), (-1, 1), (0, -1), (0, 1), (1, -1), (1, 0), (1, 1)]
_DIST = np.array([2**0.5, 1, 2**0.5, 1, 1, 2**0.5, 1, 2**0.5])


def slope_aspect(dem: np.ndarray, res_m: float) -> tuple[np.ndarray, np.ndarray]:
    z = np.where(np.isfinite(dem), dem, np.nanmean(dem))
    dzdy, dzdx = np.gradient(z, res_m)
    slope = np.degrees(np.arctan(np.hypot(dzdx, dzdy)))
    aspect = (np.degrees(np.arctan2(-dzdx, dzdy)) + 360) % 360  # 0 = north, clockwise
    slope[~np.isfinite(dem)] = np.nan
    aspect[~np.isfinite(dem)] = np.nan
    return slope.astype("float32"), aspect.astype("float32")


def fill_depressions(dem: np.ndarray, eps: float = 1e-3) -> np.ndarray:
    """Priority-flood depression filling; NaN cells are treated as outlets (edges of valid data)."""
    h, w = dem.shape
    z = np.where(np.isfinite(dem), dem, -np.inf).astype("float64")
    filled = z.copy()
    closed = np.zeros((h, w), dtype=bool)
    pq: list[tuple[float, int, int]] = []
    edge = np.zeros((h, w), dtype=bool)
    edge[0, :] = edge[-1, :] = edge[:, 0] = edge[:, -1] = True
    edge |= ndimage.binary_dilation(~np.isfinite(dem)) & np.isfinite(dem)
    for r, c in zip(*np.nonzero(edge & np.isfinite(dem)), strict=True):
        heapq.heappush(pq, (filled[r, c], int(r), int(c)))
        closed[r, c] = True
    closed |= ~np.isfinite(dem)
    while pq:
        zc, r, c = heapq.heappop(pq)
        for dr, dc in _OFFS:
            rr, cc = r + dr, c + dc
            if 0 <= rr < h and 0 <= cc < w and not closed[rr, cc]:
                closed[rr, cc] = True
                if filled[rr, cc] <= zc:
                    filled[rr, cc] = zc + eps
                heapq.heappush(pq, (filled[rr, cc], rr, cc))
    filled[~np.isfinite(dem)] = np.nan
    return filled.astype("float64")


def d8_flow_accumulation(filled: np.ndarray) -> np.ndarray:
    """Number of upstream cells (including itself) draining through each cell."""
    h, w = filled.shape
    z = np.where(np.isfinite(filled), filled, np.inf)
    pad = np.pad(z, 1, constant_values=np.inf)
    drops = np.stack(
        [
            (z - pad[1 + dr : 1 + dr + h, 1 + dc : 1 + dc + w]) / d
            for (dr, dc), d in zip(_OFFS, _DIST, strict=True)
        ]
    )
    drops[~np.isfinite(drops)] = -np.inf
    best = np.argmax(drops, axis=0)
    has_out = np.max(drops, axis=0) > 0
    order = np.argsort(-np.where(np.isfinite(filled), filled, -np.inf), axis=None)
    acc = np.ones(h * w, dtype="float64")
    acc[~np.isfinite(filled).ravel()] = 0
    offs = np.array(_OFFS)
    best_f, has_f = best.ravel(), has_out.ravel()
    for idx in order:
        if not has_f[idx] or acc[idx] == 0:
            continue
        r, c = divmod(int(idx), w)
        dr, dc = offs[best_f[idx]]
        rr, cc = r + dr, c + dc
        if 0 <= rr < h and 0 <= cc < w:
            acc[rr * w + cc] += acc[idx]
    return acc.reshape(h, w).astype("float32")


def drainage_features(dem: np.ndarray, res_m: float, threshold_km2: float = 2.0) -> dict[str, np.ndarray]:
    filled = fill_depressions(dem)
    acc = d8_flow_accumulation(filled)
    cell_km2 = (res_m / 1000.0) ** 2
    drainage = acc * cell_km2 >= threshold_km2
    if not drainage.any():
        drainage = acc >= np.nanpercentile(acc, 99)
    dist_px, (ir, ic) = ndimage.distance_transform_edt(~drainage, return_indices=True)
    rel_elev = dem - dem[ir, ic]
    valid = np.isfinite(dem)
    out = {
        "flow_accumulation_log": np.where(valid, np.log1p(acc), np.nan).astype("float32"),
        "distance_to_drainage_m": np.where(valid, dist_px * res_m, np.nan).astype("float32"),
        "height_above_drainage_m": np.where(valid, rel_elev, np.nan).astype("float32"),
        "depression_depth_m": np.where(valid, filled - dem, np.nan).astype("float32"),
    }
    return out
