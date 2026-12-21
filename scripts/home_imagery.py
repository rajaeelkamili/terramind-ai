"""Build the before/after satellite photos of the four home cards.

Real Sentinel-2 L2A scenes (Copernicus), read from the public ``sentinel-cogs`` archive on AWS. Both dates of a pair
cover the same ground and go through the same tone curve, computed on the two together, so a visible difference is a
difference on the ground (or in the air), not in the processing. Nothing is drawn, removed or added.

    python scripts/home_imagery.py frontend/public/home
"""

from __future__ import annotations

import json
import sys
import time
import urllib.request
from pathlib import Path

import numpy as np
import rasterio
from PIL import Image
from rasterio.windows import from_bounds

ITEMS = "https://earth-search.aws.element84.com/v1/collections/sentinel-2-l2a/items/"
SIZE = 1000  # pixels

# name: (scene before, scene after, centre x, centre y in the scene's UTM zone, side in km)
PAIRS = {
    "drought": (
        "S2B_29SPR_20170904_0_L2A",
        "S2A_29SPR_20240912_0_L2A",
        634400,
        3590400,
        17.0,
    ),  # Al Massira reservoir
    "fire": ("S2B_30STE_20220710_0_L2A", "S2A_30STE_20220715_0_L2A", 287500, 3904000, 20.0),  # western Rif
    "flood": ("S2A_29RQP_20240830_0_L2A", "S2A_29RQP_20241029_0_L2A", 739700, 3300200, 15.0),  # Lake Iriqui
    "land": (
        "S2A_30RTU_20180504_0_L2A",
        "S2B_30RTU_20250502_0_L2A",
        228100,
        3358300,
        6.4,
    ),  # Draa palm groves, Zagora
}


def retry(read, attempts: int = 10):
    """Small remote reads, on connections that come and go."""
    for left in range(attempts - 1, -1, -1):
        try:
            return read()
        except OSError:  # URLError and RasterioIOError included
            if not left:
                raise
            time.sleep(4)


def read_item(scene: str) -> dict:
    with urllib.request.urlopen(ITEMS + scene, timeout=60) as r:  # noqa: S310 - fixed https address
        return json.load(r)


def read_band(href: str, x: float, y: float, half: float) -> np.ndarray:
    with rasterio.open(href) as ds:
        win = from_bounds(x - half, y - half, x + half, y + half, ds.transform)
        return ds.read(
            1, window=win, out_shape=(SIZE, SIZE), resampling=rasterio.enums.Resampling.cubic
        ).astype("float32")


def darkest(href: str) -> float:
    with rasterio.open(href) as ds:
        a = ds.read(1, out_shape=(343, 343))
    return float(a[a > 0].min())


def reflectance(scene: str, x: float, y: float, km: float) -> np.ndarray:
    item = retry(lambda: read_item(scene))
    # Recent products add 1000 to every value; the archive removes it, but its metadata does not always say so (the
    # 2022-07-15 scene is wrong). The values tell: with the offset, nothing in the whole scene would be below 1000.
    if retry(lambda: darkest(item["assets"]["blue"]["href"])) >= 1000:
        raise ValueError(f"{scene}: the +1000 radiometric offset is still there")
    half, bands = km * 500, []
    for band in ("red", "green", "blue"):
        a = retry(lambda href=item["assets"][band]["href"]: read_band(href, x, y, half))
        if (a == 0).mean() > 0.001:
            raise ValueError(f"{scene}: part of the frame has no data")
        bands.append(a / 10000)
    return np.clip(np.stack(bands, -1), 0, 1)


def tone(pair: list[np.ndarray]) -> list[np.ndarray]:
    lo = np.percentile(np.concatenate([a.reshape(-1, 3) for a in pair]), 0.5, axis=0) * 0.85
    hi = np.percentile(np.concatenate([a.reshape(-1, 3) for a in pair]), 99.7)
    out = []
    for a in pair:
        v = np.clip((a - lo) / (hi - lo), 0, 1) ** (1 / 1.5)
        grey = v.mean(-1, keepdims=True)
        out.append((np.clip(grey + (v - grey) * 1.15, 0, 1) * 255).astype("uint8"))
    return out


def main(out: Path) -> None:
    out.mkdir(parents=True, exist_ok=True)
    with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR"):
        for name, (before, after, x, y, km) in PAIRS.items():
            for when, img in zip(
                ("before", "after"), tone([reflectance(s, x, y, km) for s in (before, after)]), strict=True
            ):
                path = out / f"{name}-{when}.webp"
                Image.fromarray(img).save(path, quality=80, method=6)
                print(path.name, path.stat().st_size // 1024, "KB")


if __name__ == "__main__":
    main(Path(sys.argv[1] if len(sys.argv) > 1 else "frontend/public/home"))
