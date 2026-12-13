import os

import pytest


def pytest_collection_modifyitems(config, items):
    """Network tests hit real public APIs; run them only with TM_RUN_NETWORK_TESTS=1."""
    if os.environ.get("TM_RUN_NETWORK_TESTS") == "1":
        return
    skip = pytest.mark.skip(reason="network test (set TM_RUN_NETWORK_TESTS=1)")
    for it in items:
        if "network" in it.keywords:
            it.add_marker(skip)
