"""Populate the platform with data.

  python scripts/bootstrap.py --mode real   # download open data + run all analyses (≈1–2 h, needs internet)
  python scripts/bootstrap.py --mode demo   # offline: SYNTHETIC flood stack + experiment, clearly labelled

Real mode steps can be run individually (see docs/devops/README.md). Demo mode never touches the
real-data folders' content and every output it produces carries origin = "synthetic".
"""

from __future__ import annotations

import argparse
import logging
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT), str(ROOT / "backend")]

REAL_STEPS = [
    (
        "regional ingest (boundaries, NASA POWER climate, FIRMS)",
        [sys.executable, "-m", "data_engineering.pipelines.regional"],
    ),
    (
        "regional analyses (SPI, fire weather, forecast benchmark)",
        [sys.executable, "-m", "ai_engine.analyses", "drought"],
    ),
    ("", [sys.executable, "-m", "ai_engine.analyses", "fire"]),
    ("", [sys.executable, "-m", "ai_engine.analyses", "forecast"]),
    (
        "flood case study ingest (Sentinel-1/2, DEM, WorldCover, CHIRPS, POWER)",
        [sys.executable, "-m", "data_engineering.pipelines.flood_event", "--area", "iriqui_2024"],
    ),
    (
        "flood multimodal experiment (ablation, fusion, SHAP)",
        [sys.executable, "-m", "ai_engine.flood.experiment", "--area", "iriqui_2024"],
    ),
    (
        "vegetation composites 2017–2025 (Drâa)",
        [sys.executable, "-m", "data_engineering.pipelines.vegetation"],
    ),
    ("land-degradation trend analysis", [sys.executable, "-m", "ai_engine.analyses", "land"]),
]


def run_real(skip: set[int]) -> None:
    for i, (label, cmd) in enumerate(REAL_STEPS, 1):
        if i in skip:
            continue
        print(f"[{i}/{len(REAL_STEPS)}] {label or ' '.join(cmd[2:])}", flush=True)
        t = time.time()
        r = subprocess.run(cmd, cwd=ROOT, check=False)  # noqa: S603 — fixed module list, no user input
        print(f"    -> exit {r.returncode} in {time.time() - t:.0f}s", flush=True)
        if r.returncode != 0:
            print("    step failed; continuing with independent steps (re-run it later)", flush=True)


def run_demo() -> None:
    from ai_engine.common.synthetic import make_synthetic_flood_stack
    from ai_engine.flood import experiment
    from data_engineering import data_dir

    d = make_synthetic_flood_stack(data_dir() / "flood" / "synthetic_demo")
    print(f"SYNTHETIC stack written to {d}")
    experiment.run("synthetic_demo", n_folds=3, quick=True)
    print("SYNTHETIC experiment done — every layer, metric and report is labelled 'synthetic'.")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--mode", choices=["real", "demo"], required=True)
    ap.add_argument("--skip", type=int, nargs="*", default=[], help="real mode: step numbers to skip")
    a = ap.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    run_real(set(a.skip)) if a.mode == "real" else run_demo()


if __name__ == "__main__":
    main()
