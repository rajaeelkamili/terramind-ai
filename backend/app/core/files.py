"""In-memory access to the result files written by pipelines and jobs.

The files change only when a job rewrites them, but the API used to list, stat, read and parse them on every request,
which is slow on network or bind-mounted volumes. Contents are kept parsed here and reloaded when a file's mtime or
size changes, so a new result shows up without a restart.

In the API a background thread (``watch``) looks for changes every ``WATCH_SECONDS``, so no request waits for the disk.
Without it (tests, scripts), or if it stops, a file is checked by the caller once its last check is too old.

Parsed contents are shared between requests: callers must not modify them.
"""

from __future__ import annotations

import json
import logging
import threading
import time
from collections.abc import Callable
from pathlib import Path
from typing import Any

log = logging.getLogger("terramind.files")

CHECK_SECONDS = 2.0  # age after which the caller checks by itself
WATCH_SECONDS = 5.0  # background check period
WATCHED_MAX_AGE = (
    60.0  # with the watcher on: an older check means it is stuck, so callers check by themselves again
)

Signature = tuple[int, int]  # mtime (ns), size

_signatures: dict[Path, tuple[float, Signature]] = {}
_listings: dict[tuple[Path, str], tuple[float, list[Path]]] = {}
_contents: dict[Path, tuple[Signature, Any]] = {}
_watching = False


def _max_age() -> float:
    return WATCHED_MAX_AGE if _watching else CHECK_SECONDS


def signature(path: Path) -> Signature | None:
    """Identity of the file's current version, or None if it does not exist.

    Missing files are not remembered: paths can come from a URL, and a new file must be seen at once.
    """
    hit = _signatures.get(path)
    if hit and time.monotonic() - hit[0] < _max_age():
        return hit[1]
    return _check(path)


def _check(path: Path) -> Signature | None:
    now = time.monotonic()
    try:
        st = path.stat()
    except (FileNotFoundError, NotADirectoryError):
        _signatures.pop(path, None)
        _contents.pop(path, None)
        return None
    sig = (st.st_mtime_ns, st.st_size)
    _signatures[path] = (now, sig)
    return sig


def listing(root: Path, pattern: str) -> list[Path]:
    """Sorted ``root.glob(pattern)``. Only for fixed roots and patterns, never for user input."""
    hit = _listings.get((root, pattern))
    if hit and time.monotonic() - hit[0] < _max_age():
        return hit[1]
    return _list(root, pattern)


def _list(root: Path, pattern: str) -> list[Path]:
    now = time.monotonic()
    paths = sorted(root.glob(pattern))
    _listings[(root, pattern)] = (now, paths)
    return paths


def read_json(path: Path) -> Any | None:
    """Parsed content, or None if the file does not exist. Shared: do not modify."""
    sig = signature(path)
    if sig is None:
        return None
    hit = _contents.get(path)
    if hit and hit[0] == sig:
        return hit[1]
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:  # removed since the last check
        clear(path)
        return None
    _contents[path] = (sig, data)
    return data


def refresh() -> bool:
    """Check everything known so far against the disk; True if something changed."""
    changed = False
    for key, (_, before) in list(_listings.items()):
        changed |= _list(*key) != before
    for path, (_, before) in list(_signatures.items()):
        changed |= _check(path) != before
    return changed


def watch(warm: Callable[[], None]) -> Callable[[], None]:
    """Start the background check and return the function that stops it.

    ``warm`` prepares the expensive results; it runs at start-up and after each change, so visitors do not pay for it."""
    stop = threading.Event()

    def loop() -> None:
        global _watching
        due = True
        while not stop.is_set():
            try:
                due |= refresh()
                if due:
                    warm()
                due = False
                _watching = True
            except (
                Exception
            ):  # e.g. a file caught half-written: callers report it, the next round tries again
                log.warning("result files check failed", exc_info=True)
            stop.wait(WATCH_SECONDS)

    thread = threading.Thread(target=loop, name="tm-files", daemon=True)
    thread.start()

    def end() -> None:
        global _watching
        stop.set()
        thread.join(timeout=5)
        _watching = False

    return end


def clear(path: Path | None = None) -> None:
    """Forget one file, or everything."""
    if path is None:
        _signatures.clear()
        _listings.clear()
        _contents.clear()
    else:
        _signatures.pop(path, None)
        _contents.pop(path, None)
