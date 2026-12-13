import numpy as np
import pandas as pd

from ai_engine.drought import indicators
from ai_engine.fire import fire_weather
from ai_engine.land_degradation import trend


def _precip(years=40, seed=0):
    rng = np.random.default_rng(seed)
    idx = pd.date_range("1985-01-01", periods=12 * years, freq="MS")
    clim = 30 + 25 * np.cos(2 * np.pi * (idx.month - 1) / 12)
    return pd.Series(rng.gamma(2.0, clim / 2.0), index=idx)


def test_spi_is_approximately_standard_normal_in_reference_period():
    s = _precip()
    out = indicators.spi(s, scale=3)
    ref = out.loc["1991":"2020", "spi"].dropna()
    assert abs(ref.mean()) < 0.15
    assert 0.8 < ref.std() < 1.2


def test_spi_detects_imposed_drought():
    s = _precip()
    s.loc["2022-01":"2022-12"] *= 0.15
    out = indicators.spi(s, scale=3)
    assert out.loc["2022-06", "spi"].iloc[0] < -1.5


def test_spi_classification():
    assert indicators.classify_spi(-2.3) == "extremely dry"
    assert indicators.classify_spi(0.1) == "near normal"
    assert indicators.classify_spi(None) is None


def test_vci_bounds():
    v = indicators.vci({2020: np.array([0.1, 0.3]), 2021: np.array([0.2, 0.1]), 2022: np.array([0.3, 0.2])})
    assert np.nanmin(v[2020]) >= 0 and np.nanmax(v[2022]) <= 100
    assert v[2022][0] == 100


def test_theil_sen_recovers_trend_and_significance():
    years = np.arange(2017, 2026).astype(float)
    rng = np.random.default_rng(0)
    stack = np.stack([0.4 - 0.02 * (y - 2017) + rng.normal(0, 0.002, (5, 5)) for y in years])
    res = trend.theil_sen_mk(stack, years)
    assert np.allclose(res["sen_slope"], -0.02, atol=0.003)
    assert np.all(res["mk_p"] < 0.01)
    assert np.all(trend.classify(stack, res) == -1)


def test_no_trend_in_noise_is_mostly_unclassified():
    years = np.arange(2017, 2026).astype(float)
    rng = np.random.default_rng(3)
    stack = rng.normal(0.3, 0.05, (9, 30, 30))
    res = trend.theil_sen_mk(stack, years)
    assert (trend.classify(stack, res) == 0).mean() > 0.85


def test_hdw_proxy_increases_with_heat_dryness_and_wind():
    df = pd.DataFrame({"T2M_MAX": [20, 35], "RH2M": [60, 10], "WS2M": [2, 8]})
    h = fire_weather.hdw_proxy(df)
    assert h.iloc[1] > h.iloc[0] > 0
