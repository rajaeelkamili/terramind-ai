"""The worker loop (app/worker.py) without a database: the queue is faked, nothing is listened on."""

from __future__ import annotations

import signal

import pytest
from app import worker


@pytest.fixture
def loop(monkeypatch, tmp_path):
    """Two jobs, then an empty queue; a stop signal arrives during the first wait."""
    queue = [11, 12]
    seen: dict = {"executed": [], "claimed_by": set(), "sleeps": 0, "handlers": {}, "port": None}

    def claim_next(name):
        seen["claimed_by"].add(name)
        return queue.pop(0) if queue else None

    def sleep(_s):
        seen["sleeps"] += 1
        seen["handlers"][signal.SIGTERM]()  # what the platform does to stop the pod

    monkeypatch.setattr(worker, "_stop", False)
    monkeypatch.setattr(worker, "claim_next", claim_next)
    monkeypatch.setattr(worker, "execute", lambda job_id, name: seen["executed"].append((job_id, name)))
    monkeypatch.setattr(worker, "start_http_server", lambda port: seen.__setitem__("port", port))
    monkeypatch.setattr(worker.signal, "signal", lambda sig, h: seen["handlers"].__setitem__(sig, h))
    monkeypatch.setattr(
        worker.threading, "Thread", lambda target, daemon: type("T", (), {"start": lambda self: None})()
    )
    monkeypatch.setattr(worker.time, "sleep", sleep)
    monkeypatch.setattr(worker.socket, "gethostname", lambda: "test-host")
    monkeypatch.setattr(worker, "HEARTBEAT_FILE", tmp_path / "heartbeat")
    return seen


def test_runs_every_queued_job_then_stops_on_sigterm(loop):
    worker.main()
    assert loop["executed"] == [(11, "worker@test-host"), (12, "worker@test-host")]
    assert loop["claimed_by"] == {"worker@test-host"}
    assert loop["sleeps"] == 1  # it waited once on the empty queue, then saw the signal
    assert loop["port"] == 9101  # Prometheus metrics
    assert set(loop["handlers"]) == {signal.SIGTERM, signal.SIGINT}
    assert worker._stop is True


def test_heartbeat_touches_the_file_until_stopped(monkeypatch, tmp_path):
    beat = tmp_path / "heartbeat"
    monkeypatch.setattr(worker, "HEARTBEAT_FILE", beat)
    monkeypatch.setattr(worker, "_stop", False)
    monkeypatch.setattr(worker.time, "sleep", lambda _s: worker._graceful())
    worker._heartbeat_loop()
    assert beat.exists()
    assert worker.HEARTBEAT._value.get() > 0
