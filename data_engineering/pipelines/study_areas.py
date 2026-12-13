"""Study areas used by the pipelines. Each is a real place and a real, documented event or period."""

from __future__ import annotations

from dataclasses import dataclass, field


@dataclass(frozen=True)
class FloodEventArea:
    key: str
    name: str
    bbox: tuple[float, float, float, float]
    event: str
    event_date: str
    pre_window: str
    post_window: str
    historical_years: tuple[int, ...]
    historical_months: str  # MM-DD/MM-DD window inside each historical year
    rainfall_window: tuple[str, str]
    resolution_m: float = 100.0
    references: tuple[str, ...] = field(default_factory=tuple)


IRIQUI_2024 = FloodEventArea(
    key="iriqui_2024",
    name="Lake Iriqui basin (Drâa-Tafilalet / Souss-Massa)",
    bbox=(-6.85, 29.62, -6.15, 30.0),
    event="Extratropical cyclone over the north-western Sahara, 7–8 September 2024",
    event_date="2024-09-08",
    pre_window="2024-06-01T00:00:00Z/2024-08-31T23:59:59Z",
    post_window="2024-09-28T00:00:00Z/2024-10-15T23:59:59Z",
    historical_years=(2018, 2019, 2020, 2021, 2022, 2023),
    historical_months="01-01/04-30",
    rainfall_window=("2024-09-01", "2024-09-30"),
    references=(
        "NASA Earth Observatory — A Deluge for the Sahara (2024): https://earthobservatory.nasa.gov/images/153320/a-deluge-for-the-sahara",
        "Lake Iriqui reported maximum extent ≈ 81 km² about one month after 8 Sept 2024 (peer-reviewed study, see docs).",
    ),
)

FLOOD_AREAS = {IRIQUI_2024.key: IRIQUI_2024}


@dataclass(frozen=True)
class VegetationArea:
    key: str
    name: str
    bbox: tuple[float, float, float, float]
    years: tuple[int, ...]
    season: str  # MM-DD/MM-DD — same phenological window each year to control seasonality
    resolution_m: float = 100.0


DRAA_OASES = VegetationArea(
    key="draa_zagora",
    name="Middle Drâa valley oases (Zagora)",
    bbox=(-5.95, 30.2, -5.65, 30.45),
    years=(2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025),
    season="03-01/04-30",
)

VEGETATION_AREAS = {DRAA_OASES.key: DRAA_OASES}
