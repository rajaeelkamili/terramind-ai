"""Load a flood feature stack and expose it per modality."""

from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path

import numpy as np

from data_engineering import data_dir
from data_engineering.geospatial.raster import GridSpec

MODALITIES = ("satellite", "meteorological", "geospatial", "historical")


@dataclass
class FloodStack:
    area: str
    root: Path
    grid: GridSpec
    layers: dict[str, np.ndarray]
    modality_of: dict[str, str]
    manifest: dict

    @property
    def origin(self) -> str:
        return self.manifest.get("origin", "real")

    def features(self, modality: str) -> list[str]:
        """Feature layers of a modality, excluding layers that are constant (no information) in the valid area."""
        out = []
        for k, m in self.modality_of.items():
            if m != modality or k not in self.layers:
                continue
            a = self.layers[k][self._valid] if hasattr(self, "_valid") else self.layers[k]
            if np.nanstd(a) > 0:
                out.append(k)
        return out

    def __post_init__(self) -> None:
        self._valid = self.valid_mask()

    def available_modalities(self) -> list[str]:
        return [m for m in MODALITIES if self.features(m)]

    def valid_mask(self) -> np.ndarray:
        lab = self.layers["flood_label"]
        m = np.isfinite(lab)
        if "elevation_m" in self.layers:
            m &= np.isfinite(self.layers["elevation_m"])
        return m

    def matrix(self, modality: str, mask: np.ndarray | None = None) -> np.ndarray:
        names = self.features(modality)
        arrs = [self.layers[n][mask] if mask is not None else self.layers[n].ravel() for n in names]
        return np.column_stack(arrs).astype("float32")

    def modal_inputs(self, modalities, mask: np.ndarray | None = None) -> dict[str, np.ndarray]:
        return {m: self.matrix(m, mask) for m in modalities}


def stack_dir(area: str) -> Path:
    return data_dir() / "flood" / area


def load_stack(area: str, root: Path | None = None) -> FloodStack:
    root = root or stack_dir(area)
    manifest = json.loads((root / "manifest.json").read_text(encoding="utf-8"))
    with np.load(root / "stack.npz") as z:
        layers = {k: z[k] for k in z.files}
    return FloodStack(area, root, GridSpec.from_dict(manifest["grid"]), layers, manifest["layers"], manifest)
