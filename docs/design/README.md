# TerraMind visual identity — "The Basalt Observatory"

TerraMind is an instrument for observing the Earth, so the interface is built like one: a dark mineral material, a
map that comes first, hairlines instead of boxes, one signal colour for where the instrument is pointing, and one
sensor colour per environmental domain. Tokens live in `frontend/src/styles/tokens.css`.

## How the direction was chosen

Three directions were compared before implementation:

| Direction | Idea | Verdict |
|---|---|---|
| **Basalt Observatory** | Volcanic basalt + mineral white, acid-chartreuse signal, one spectral-band colour per domain | **Chosen.** Map-native (imagery and hillshade read best on dark), and the sensor-band idea ties every domain colour to how that domain is actually observed. |
| Mineral Survey Sheet | Limestone white, ink black, cartographic red; a printed survey | Rejected: too close to the previous parchment identity and to the "beige editorial" template. |
| False-Colour Composite | Infrared false-colour palette (vegetation in red) | Rejected: red-as-vegetation collides with red-as-danger; ambiguous for a risk product. |

## Type

| Role | Face | Use |
|---|---|---|
| Display | Space Grotesk 400–600, tight tracking | statements, page titles, every headline figure |
| Interface | IBM Plex Sans 400–600 | reading text, controls, tables |
| Measurement | IBM Plex Mono 400–500 | coordinates, timestamps, units, dataset ids, index numbers |

Plex Sans and Plex Mono share one skeleton; Space Grotesk gives the figures and statements their character.
Units keep their case (`nm`, `µm`): labels are written in capitals, never transformed, so `µm` can't turn into `MM`.

## Colour — every colour has one job

| Job | Values | Rule |
|---|---|---|
| Material | basalt `#0E0F0D` `#141613` `#1B1D19` `#252822`, mineral `#ECE8DF` | surfaces and text; never data |
| Signal | chartreuse `#C9F24A` | active, selected, focus, "now". Never data, never danger |
| Domain (sensor) | flood `#45C8D8` (SWIR / C-band water) · fire `#FF6A3D` (thermal IR) · drought `#E4B23C` (sulfur) · land `#C47A4E` (iron oxide) | mastheads, icons, single-series charts of that domain; not a data encoding |
| Diverging dry ↔ wet | `#D8613C → #7E8079 → #2FA4B5` | SPI and anomalies; same stops in `charts/scales.ts` and `backend/app/services/layers.py` |
| Heat | `#3A1A12 → #FFC89E` | percentiles |
| NDVI trend | `#D06A3E → #7E8079 → #7DBF6A` | decline ↔ greening |
| Risk classes | critical `#E5484D`, high `#F08A3B`, moderate `#E3C24C`, low `#78C08E`, unknown `#7C7F78` | always with a label |
| Evidence origin | observed `#7FD0D8`, derived `#D9C79A`, model estimate `#C3A6EC`, synthetic `#E8B85E` (dashed) | a model estimate is lavender on purpose: it can never be mistaken for a warning |
| Categorical series | `#2BB3A3 #E07A55 #7398E6 #BE9019 #C77BC0` | modality identity, fixed order; validated on dark (CVD, contrast) |

Text contrast on basalt: 15.9 : 1 / 9.0 : 1 / 5.4 : 1.

## Signature elements

* **The observatory.** The first page opens on the instrument: a full-height map of Morocco with thematic lenses,
  timeline and region triage, captioned by the one finding the data supports today ("Morocco, observed." + the
  driest region from `/drought/summary`). Below 1100 px the caption moves above the map so it never covers land.
* **Spotlight.** Every map dims land and sea outside Morocco's national outline (ADM1 rings dissolved by edge
  cancellation) and draws the border as a light halo.
* **Instrument frame.** Maps carry corner reticles, a true graticule with edge coordinates, a cursor read-out and a
  chartreuse scanning line while tiles are acquired (`aria-busy`).
* **Sensor-band signature.** Each hazard masthead shows a log-scaled spectrum (0.4–12 µm) with a notch at the bands
  the module really uses: flood — green 560 nm + SWIR 1610 nm (Sentinel-2 MNDWI) and Sentinel-1 C-band;
  fire — VIIRS I4 3.74 µm; land — red 665 nm + NIR 842 nm (NDVI); drought — precipitation, so no band.
* **Evidence mastheads** (`components/DomainBackdrop.tsx`). Each module's masthead is drawn from its own data:
  FIRMS detections at their true positions (fire), the national SPI-12 record as monthly stripes (drought), the
  served observed-water raster (flood), mean NDVI per year as strata (land). If data is missing, nothing is drawn.
* **Instrument index.** Navigation entries are numbered in mono, carry their domain's sensor colour, and the
  current one is marked with a chartreuse rule.

## Motion

Purposeful only, and disabled under `prefers-reduced-motion`: rasters fade in when a layer is activated (650 ms);
a hairline in the domain colour sweeps the top of each new view; the map scan line runs while data loads; the
observation dot blinks slowly. No decorative loops.

## Rules

No decorative chart without served data; descriptive counts say what they count; every figure carries its origin
mark; missing months stay empty; no rounded cards or shadows on the page; nothing empty on screen when a sensible
default exists.
