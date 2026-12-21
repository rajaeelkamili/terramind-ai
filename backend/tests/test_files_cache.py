"""Result files are kept in memory, but a rewritten, added or removed file must be picked up without a restart."""

import json
import os
import time

import pytest
from app.core import files
from app.core.config import get_settings
from app.services import analytics


@pytest.fixture(autouse=True)
def _fresh():
    files.clear()
    yield
    files.clear()


def _write(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data), encoding="utf-8")


def test_unchanged_file_is_parsed_once(tmp_path):
    p = tmp_path / "a.json"
    _write(p, {"v": 1})
    assert files.read_json(p) is files.read_json(p)


def test_rewritten_file_is_reloaded_after_the_check_delay(tmp_path, monkeypatch):
    p = tmp_path / "a.json"
    _write(p, {"v": 1})
    assert files.read_json(p) == {"v": 1}
    _write(p, {"v": 2})  # same size: only the modification time tells them apart
    os.utime(p, ns=(1, 1))
    monkeypatch.setattr(files, "CHECK_SECONDS", 0)
    assert files.read_json(p) == {"v": 2}


def test_new_file_is_seen_at_once_and_removed_file_is_forgotten(tmp_path, monkeypatch):
    p = tmp_path / "a.json"
    assert files.read_json(p) is None
    _write(p, {"v": 1})
    assert files.read_json(p) == {"v": 1}
    p.unlink()
    monkeypatch.setattr(files, "CHECK_SECONDS", 0)
    assert files.read_json(p) is None
    assert p not in files._contents


def test_missing_paths_are_not_remembered(tmp_path):
    for i in range(50):
        files.read_json(tmp_path / f"{i}.json")
    assert not files._signatures and not files._contents


def test_regions_map_follows_its_sources_and_leaves_them_untouched(client, monkeypatch):
    monkeypatch.setattr(files, "CHECK_SECONDS", 0)
    s = get_settings()
    regions, fire = (
        s.data_dir / "regions" / "morocco_adm1.geojson",
        s.artifacts_dir / "regional" / "fire.json",
    )
    assert client.get("/api/v1/regions/geojson").status_code == 404
    try:
        _write(
            regions,
            {
                "type": "FeatureCollection",
                "features": [
                    {
                        "type": "Feature",
                        "geometry": None,
                        "properties": {"region_id": "r1", "name": "Béni", "sample_points": [1]},
                    }
                ],
            },
        )
        props = client.get("/api/v1/regions/geojson").json()["features"][0]["properties"]
        assert props == {"region_id": "r1", "name": "Béni", "firms_7d": 0}
        _write(fire, {"regions": {"r1": {"hdw_percentile_in_record": 91}}, "firms": {"by_region": {"r1": 7}}})
        props = client.get("/api/v1/regions/geojson").json()["features"][0]["properties"]
        assert (props["hdw_percentile"], props["firms_7d"]) == (91, 7)
        assert analytics.regions_geojson()["features"][0]["properties"] == {
            "region_id": "r1",
            "name": "Béni",
            "sample_points": [1],
        }
    finally:
        regions.unlink(missing_ok=True)
        fire.unlink(missing_ok=True)


def test_watcher_prepares_results_and_picks_up_changes(tmp_path, monkeypatch):
    monkeypatch.setattr(files, "WATCH_SECONDS", 0.02)
    p = tmp_path / "a.json"
    _write(p, {"v": 1})
    prepared: list[int] = []
    stop = files.watch(lambda: prepared.append(files.read_json(p)["v"]))

    def wait_for(expected):
        deadline = time.monotonic() + 5
        while prepared != expected and time.monotonic() < deadline:
            time.sleep(0.01)
        assert prepared == expected

    try:
        wait_for([1])
        _write(p, {"v": 2, "more": True})
        wait_for([1, 2])
        assert files.read_json(p)["v"] == 2
        p.write_text("{ half-writ", encoding="utf-8")  # must not kill the watcher
        time.sleep(0.1)
        _write(p, {"v": 3})
        wait_for([1, 2, 3])
    finally:
        stop()
    assert not files._watching
