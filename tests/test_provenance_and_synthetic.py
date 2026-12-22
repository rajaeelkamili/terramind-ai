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


# ------------------------------------------------------------------------------------------------ experiment tracking
class FakeMlflow:
    """Records what would be sent to an MLflow server."""

    def __init__(self, existing=()):
        self.existing, self.sent = list(existing), {}

    def set_tracking_uri(self, uri):
        self.sent["uri"] = uri

    def set_experiment(self, name):
        return type("Exp", (), {"experiment_id": name})

    def search_runs(self, ids, filter_string, max_results):
        return [r for r in self.existing if r in filter_string]

    def start_run(self, run_name):
        import contextlib

        return contextlib.nullcontext()

    def set_tags(self, tags):
        self.sent["tags"] = tags

    def log_params(self, params):
        self.sent["params"] = params

    def log_metrics(self, metrics):
        self.sent.setdefault("metrics", {}).update(metrics)


def test_a_run_is_stored_then_mirrored_once(tmp_path, monkeypatch):
    import sys

    from ai_engine.common import tracking

    monkeypatch.setenv("TM_ARTIFACTS_DIR", str(tmp_path / "artifacts"))
    monkeypatch.delenv("MLFLOW_TRACKING_URI", raising=False)
    assert tracking.list_runs() == []
    run = tracking.Run("test-exp", "first", params={"a": 1}, tags={"origin": "synthetic"})
    run.log_params(b=2)
    run.log_metrics("fold 1", {"score": 0.5, "missing": float("nan"), "ok": True, "text": "x"})
    run.log_artifact(tmp_path / "model.bin")
    stored = json.loads(run.finish().read_text(encoding="utf-8"))
    assert stored["status"] == "completed" and stored["params"] == {"a": 1, "b": 2}
    assert [r["run_id"] for r in tracking.list_runs("test-exp")] == [run.id]
    assert tracking.list_runs("other") == []

    fake = FakeMlflow()
    monkeypatch.setitem(sys.modules, "mlflow", fake)
    monkeypatch.setenv("MLFLOW_TRACKING_URI", "http://mlflow.test")
    assert tracking.sync_mlflow() == {"mirrored": 1}
    assert fake.sent["metrics"] == {"fold_1.score": 0.5}  # numbers only, no NaN
    assert fake.sent["tags"]["terramind_run_id"] == run.id and fake.sent["params"] == {"a": "1", "b": "2"}

    monkeypatch.setitem(sys.modules, "mlflow", FakeMlflow(existing=[run.id]))
    assert tracking.sync_mlflow() == {"exists": 1}
    monkeypatch.setattr(FakeMlflow, "set_experiment", lambda *a: 1 / 0)
    assert tracking.sync_mlflow() == {"failed": 1}  # a broken server never stops a training run


def test_data_fingerprint_follows_the_content(tmp_path):
    from ai_engine.common.tracking import data_fingerprint

    f = tmp_path / "data.bin"
    f.write_bytes(b"one")
    first = data_fingerprint(f)
    f.write_bytes(b"two")
    assert len(first) == 16 and data_fingerprint(f) != first
