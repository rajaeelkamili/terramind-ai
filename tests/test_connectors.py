"""Source connectors with a fake HTTP transport: retries, refusals and parsing.

Every value is invented to exercise the code. The real sources are reached only by the tests marked ``network``.
"""

from __future__ import annotations

from datetime import date

import httpx
import numpy as np
import pytest
import rasterio
from affine import Affine

from data_engineering.connectors import base, credentialed, stac
from data_engineering.connectors.base import ConnectorError, CredentialsRequired
from data_engineering.connectors.credentialed import (
    ChirpsConnector,
    CopernicusDataSpaceConnector,
    MoroccoGeoHubConnector,
    connector_status,
)
from data_engineering.connectors.firms import FirmsConnector
from data_engineering.connectors.nasa_power import NasaPowerConnector
from data_engineering.connectors.stac import EarthSearchConnector, PlanetaryComputerConnector


@pytest.fixture(autouse=True)
def naps(monkeypatch):
    """No test waits for real: the requested pauses are recorded instead."""
    slept: list[float] = []
    monkeypatch.setattr(base.time, "sleep", slept.append)
    return slept


def connect(cls, handler):
    """A connector whose requests are answered by ``handler`` instead of the network."""
    return cls(httpx.Client(transport=httpx.MockTransport(handler)))


def answers(*responses):
    """Give the responses in turn; an exception is raised as a network failure."""
    queue = list(responses)

    def handler(request):
        r = queue.pop(0)
        if isinstance(r, Exception):
            raise r
        return r

    handler.left = queue
    return handler


# ------------------------------------------------------------------------------------------------ shared HTTP client
def test_get_retries_a_busy_server_and_honours_its_delay(naps):
    h = answers(
        httpx.Response(429, headers={"Retry-After": "7"}),
        httpx.Response(503, headers={"Retry-After": "900"}),
        httpx.ConnectError("cable unplugged"),
        httpx.Response(200, json={"ok": 1}),
    )
    assert connect(NasaPowerConnector, h).get_json("https://example.test/x") == {"ok": 1}
    assert 7 in naps and 30 in naps  # the second delay is capped
    assert max(naps) <= 30


def test_get_gives_up_after_the_last_attempt():
    h = answers(*[httpx.Response(500)] * 4)
    with pytest.raises(ConnectorError, match="unavailable after 4 attempts: HTTP 500"):
        connect(NasaPowerConnector, h).get("https://example.test/x")


def test_get_does_not_retry_a_refusal():
    h = answers(httpx.Response(404), httpx.Response(200))
    with pytest.raises(ConnectorError, match="returned HTTP 404"):
        connect(NasaPowerConnector, h).get("https://example.test/x")
    assert len(h.left) == 1


def test_get_json_names_the_source_of_an_invalid_answer():
    with pytest.raises(ConnectorError, match="NASA POWER returned invalid JSON"):
        connect(NasaPowerConnector, answers(httpx.Response(200, text="<html>"))).get_json(
            "https://example.test"
        )


# ------------------------------------------------------------------------------------------------ NASA POWER
def power(block):
    return answers(httpx.Response(200, json={"properties": {"parameter": block}}))


def test_power_daily_turns_the_fill_value_into_missing_data():
    seen = []

    def handler(request):
        seen.append(dict(request.url.params))
        block = {"T2M": {"20010302": -999.0, "20010301": 12.0}}
        return httpx.Response(200, json={"properties": {"parameter": block}})

    df = connect(NasaPowerConnector, handler).daily(
        -7.123456, 31.0, date(2001, 3, 1), date(2001, 3, 2), ("T2M",)
    )
    assert df.index.is_monotonic_increasing
    assert df["T2M"].iloc[0] == 12.0 and np.isnan(df["T2M"].iloc[1])
    assert (seen[0]["start"], seen[0]["end"], seen[0]["longitude"]) == ("20010301", "20010302", "-7.1235")


def test_power_monthly_drops_the_annual_row_and_converts_to_totals():
    c = connect(NasaPowerConnector, power({"PRECTOTCORR": {"200101": 1.0, "200102": 2.0, "200113": 1.5}}))
    df = c.monthly(-7, 31, 2001, 2001)
    assert list(df.index.month) == [1, 2]
    assert list(df["PRECIP_MM"]) == [31.0, 56.0]


@pytest.mark.parametrize("call", ["daily", "monthly"])
def test_power_reports_a_malformed_answer(call):
    c = connect(NasaPowerConnector, answers(httpx.Response(200, json={"messages": ["bad point"]})))
    args = (date(2001, 1, 1), date(2001, 1, 2)) if call == "daily" else (2001, 2001)
    with pytest.raises(ConnectorError, match="malformed"):
        getattr(c, call)(-7, 31, *args)


# ------------------------------------------------------------------------------------------------ FIRMS
CSV = "latitude,longitude,acq_date,acq_time\n31.0,-7.0,2001-03-01,905\n50.0,2.0,2001-03-01,1200\n95.0,-7.0,2001-03-01,1200\n"


def test_firms_recent_keeps_the_area_and_reports_the_feeds_that_failed():
    def handler(request):
        return httpx.Response(404) if "MODIS" in request.url.path else httpx.Response(200, text=CSV)

    df = connect(FirmsConnector, handler).recent("24h")
    assert len(df) == 3 and set(df.latitude) == {31.0}  # one detection from each of the three working feeds
    assert df.acq_datetime.iloc[0].isoformat() == "2001-03-01T09:05:00+00:00"
    assert len(df.attrs["errors"]) == 1 and df.attrs["errors"][0].startswith("MODIS")


def test_firms_recent_refuses_an_unknown_window_and_an_empty_source():
    with pytest.raises(ValueError, match="24h, 48h or 7d"):
        connect(FirmsConnector, answers()).recent("30d")
    with pytest.raises(ConnectorError, match="No FIRMS public feed.*missing columns"):
        connect(FirmsConnector, lambda r: httpx.Response(200, text="a,b\n1,2\n")).recent()


def test_firms_archive_needs_a_key_and_never_asks_more_than_ten_days(monkeypatch):
    monkeypatch.delenv("FIRMS_MAP_KEY", raising=False)
    urls = []

    def handler(request):
        urls.append(request.url.path)
        return httpx.Response(200, text=CSV)

    c = connect(FirmsConnector, handler)
    with pytest.raises(CredentialsRequired, match="FIRMS_MAP_KEY"):
        c.archive("TEST", 3, "2001-03-01")
    assert not urls
    monkeypatch.setenv("FIRMS_MAP_KEY", "test-key")
    assert set(c.archive("TEST", 99, "2001-03-01").sensor) == {"TEST"}
    assert urls[0].endswith("/10/2001-03-01")


# ------------------------------------------------------------------------------------------------ STAC catalogues
def item(i, href="https://example.test/a.tif", **props):
    return {
        "id": i,
        "bbox": [-7, 31, -6, 32],
        "properties": {"datetime": "2001-03-01T00:00:00Z", **props},
        "assets": {"vv": {"href": href, "raster:bands": [{"scale": 0.5, "offset": -1}]}, "empty": {}},
    }


def page(*items, links=()):
    return httpx.Response(
        200, json={"type": "FeatureCollection", "features": list(items), "links": list(links)}
    )


def test_stac_search_follows_the_pages_with_post_then_get():
    import json

    seen = []
    replies = answers(
        page(item("a", **{"eo:cloud_cover": 3}), links=[{"rel": "next", "href": "https://example.test/2", "method": "POST", "merge": True, "body": {"token": "t"}}]),
        page(item("b"), links=[{"rel": "next", "href": "https://example.test/3"}]),
        page(item("c")),
    )  # fmt: skip

    def handler(request):
        seen.append((request.method, json.loads(request.content or b"{}")))
        return replies(request)

    got = connect(EarthSearchConnector, handler).search("test", (-7, 31, -6, 32), "2001/2002", query={"q": 1})
    assert [i.id for i in got] == ["a", "b", "c"]
    assert [m for m, _ in seen] == ["POST", "POST", "GET"]
    assert seen[1][1]["token"] == "t" and seen[1][1]["collections"] == [
        "test"
    ]  # merged with the first request
    assert got[0].cloud_cover == 3 and got[1].cloud_cover is None
    assert got[0].scale_offset("vv") == (0.5, -1.0) and got[0].scale_offset("other") == (1.0, 0.0)
    assert list(got[0].assets) == ["vv"]


def test_stac_search_retries_then_names_the_failure():
    ok = connect(EarthSearchConnector, answers(httpx.ConnectError("x"), httpx.Response(502), page(item("a"))))
    assert len(ok.search("test", (0, 0, 1, 1), "2001")) == 1
    with pytest.raises(ConnectorError, match="network error"):
        connect(EarthSearchConnector, answers(*[httpx.ConnectError("x")] * 4)).search(
            "t", (0, 0, 1, 1), "2001"
        )
    with pytest.raises(ConnectorError, match="HTTP 400"):
        connect(EarthSearchConnector, answers(httpx.Response(400))).search("t", (0, 0, 1, 1), "2001")
    with pytest.raises(ConnectorError, match="non-FeatureCollection"):
        connect(EarthSearchConnector, answers(httpx.Response(200, json={}))).search("t", (0, 0, 1, 1), "2001")


def test_planetary_computer_signs_its_own_files_with_one_token():
    tokens = []

    def handler(request):
        if "/token/" in request.url.path:
            tokens.append(request.url.path)
            return httpx.Response(200, json={"token": "sig=test"})
        blob = "https://test.blob.core.windows.net/a.tif"
        return page(item("a", blob), item("b", blob + "?x=1"), item("c"))

    got = connect(PlanetaryComputerConnector, handler).search("sentinel-1-rtc", (0, 0, 1, 1), "2001")
    assert [i.assets["vv"].split("/")[-1] for i in got] == ["a.tif?sig=test", "a.tif?x=1&sig=test", "a.tif"]
    assert len(tokens) == 1  # kept for the next files


def test_planetary_computer_without_a_token():
    c = connect(PlanetaryComputerConnector, answers(httpx.Response(200, json={})))
    with pytest.raises(ConnectorError, match="no token"):
        c._token("test")
    assert stac.PlanetaryComputerConnector.info.credentials_configured()


# ------------------------------------------------------------------------------------------------ other sources
def test_copernicus_data_space_login(monkeypatch):
    for k in ("CDSE_USERNAME", "CDSE_PASSWORD"):
        monkeypatch.delenv(k, raising=False)
    h = answers(httpx.Response(200, json={"access_token": "abc"}), httpx.Response(401))
    c = connect(CopernicusDataSpaceConnector, h)
    with pytest.raises(CredentialsRequired, match="requires credentials"):
        c.access_token()
    monkeypatch.setenv("CDSE_USERNAME", "test")
    monkeypatch.setenv("CDSE_PASSWORD", "test")
    assert c.access_token() == "abc"
    with pytest.raises(ConnectorError, match="authentication failed"):
        c.access_token()


def test_geohub_accepts_https_layers_only():
    c = connect(MoroccoGeoHubConnector, answers(httpx.Response(200, json={"type": "FeatureCollection"})))
    with pytest.raises(ConnectorError, match="Only HTTPS"):
        c.fetch_layer("http://example.test/layer")
    assert c.fetch_layer("https://example.test/layer")["type"] == "FeatureCollection"


def test_chirps_reads_the_window_and_masks_negative_values(tmp_path, monkeypatch):
    data = np.arange(100, dtype="float32").reshape(10, 10)
    data[2, 2] = -9999
    path = tmp_path / "chirps.tif"
    profile = dict(driver="GTiff", dtype="float32", count=1, width=10, height=10, crs="EPSG:4326")
    with rasterio.open(path, "w", transform=Affine(1, 0, 0, 0, -1, 10), **profile) as dst:
        dst.write(data, 1)
    real_open = rasterio.open
    monkeypatch.setattr(rasterio, "open", lambda url: real_open(path) if "2001.03" in url else None)
    arr, transform = connect(ChirpsConnector, answers()).monthly_window(date(2001, 3, 1), (2, 5, 5, 8))
    assert arr.shape == (3, 3) and np.isnan(arr[0, 0]) and arr[0, 1] == 23
    assert transform[2] == 2 and transform[5] == 8


def test_status_lists_every_source_without_its_secrets(monkeypatch):
    monkeypatch.setenv("CDSE_USERNAME", "somebody")
    monkeypatch.setenv("CDSE_PASSWORD", "very-secret")
    monkeypatch.delenv("FIRMS_MAP_KEY", raising=False)
    status = {s["key"]: s for s in connector_status()}
    assert len(status) == 8 and status["cdse"]["credentials_configured"]
    assert "requires FIRMS_MAP_KEY" in status["nasa_firms"]["notes"]
    assert "very-secret" not in str(status) and "somebody" not in str(status)
    assert "connector_status" in credentialed.__all__
