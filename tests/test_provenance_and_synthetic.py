import json

from ai_engine.common.synthetic import make_synthetic_flood_stack
from ai_engine.flood.dataset import load_stack
from data_engineering.provenance import Catalog, DatasetRecord


def test_catalog_roundtrip(tmp_path):
    c = Catalog(tmp_path / "catalog.json")
    rec = DatasetRecord(
        id="t.x",
        name="X",
        domain="test",
        origin="observed",
        source="unit",
        source_url="",
        format="csv",
        license="CC0",
        spatial_resolution="n/a",
        acquired_at="2026-01-01T00:00:00+00:00",
        observation_start=None,
        observation_end=None,
        bbox=None,
    )
    c.upsert(rec)
    c.upsert(rec)
    data = json.loads((tmp_path / "catalog.json").read_text())
    assert list(data) == ["t.x"] and data["t.x"]["origin"] == "observed"


def test_synthetic_stack_is_labelled_synthetic(tmp_path):
    d = make_synthetic_flood_stack(tmp_path / "synthetic_demo")
    man = json.loads((d / "manifest.json").read_text())
    assert man["origin"] == "synthetic"
    st = load_stack("synthetic_demo", root=d)
    assert st.origin == "synthetic"
    mods = st.available_modalities()
    assert {"satellite", "geospatial"} <= set(mods)
    X = st.modal_inputs(mods, st.valid_mask())
    assert all(v.shape[0] == st.valid_mask().sum() for v in X.values())
