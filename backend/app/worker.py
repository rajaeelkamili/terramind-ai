"""Job worker process: ``python -m app.worker``. Polls the DB queue; exposes Prometheus metrics on :9101."""

from __future__ import annotations

import logging
import signal
import socket
import tempfile
import threading
import time
from pathlib import Path

from prometheus_client import Gauge, start_http_server

from .core.config import get_settings
from .core.logging import configure_logging
from .services.jobs import claim_next, execute

log = logging.getLogger("terramind.worker")
HEARTBEAT = Gauge("terramind_worker_heartbeat_timestamp", "Last worker loop timestamp")
_stop = False


def _graceful(*_):
    global _stop
    _stop = True


HEARTBEAT_FILE = Path(tempfile.gettempdir()) / "worker_heartbeat"


def _heartbeat_loop() -> None:
    """Liveness signal for the container healthcheck, independent of how long a job runs."""
    while not _stop:
        HEARTBEAT.set_to_current_time()
        HEARTBEAT_FILE.touch()
        time.sleep(15)


def main() -> None:
    s = get_settings()
    configure_logging(s.log_level)
    signal.signal(signal.SIGTERM, _graceful)
    signal.signal(signal.SIGINT, _graceful)
    start_http_server(9101)
    name = f"worker@{socket.gethostname()}"
    threading.Thread(target=_heartbeat_loop, daemon=True).start()
    log.info("worker started", extra={"user": name})
    while not _stop:
        job_id = claim_next(name)
        if job_id is None:
            time.sleep(3)
            continue
        log.info("running job", extra={"job_id": job_id})
        execute(job_id, name)
    log.info("worker stopped")


if __name__ == "__main__":
    main()
