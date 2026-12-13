"""TerraMind data engineering: source connectors, validation, geospatial preprocessing, pipelines.

Every artefact produced here carries a provenance record (see :mod:`data_engineering.provenance`)
so that a model output can be traced back to the exact source datasets and processing steps.
"""

import os
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]


def data_dir() -> Path:
    d = Path(os.environ.get("TM_DATA_DIR", REPO_ROOT / "data"))
    d.mkdir(parents=True, exist_ok=True)
    return d


def artifacts_dir() -> Path:
    d = Path(os.environ.get("TM_ARTIFACTS_DIR", REPO_ROOT / "artifacts"))
    d.mkdir(parents=True, exist_ok=True)
    return d
