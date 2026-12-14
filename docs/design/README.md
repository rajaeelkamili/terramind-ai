# TerraMind visual identity — "The Living Earth Atlas"

Light editorial workspace (parchment, ivory) for reading; deep forest / obsidian surfaces where contrast serves
the data (navigation, every map). Thin rules instead of boxes, serif for ideas, sans for interface, mono for
measurements. Tokens live in `frontend/src/styles/tokens.css`; `.on-dark` re-scopes the same token names for dark
surfaces, so components never branch on the surface they sit on.

## Type

| Role | Face | Use |
|---|---|---|
| Display | Instrument Serif | page and section titles, headline figures |
| Interface | Manrope 400/500/600 | body, controls, tables |
| Technical | IBM Plex Mono 400/500 | coordinates, timestamps, dataset ids, units, eyebrows |

Only the latin subsets are bundled.

## Colour — one job per colour

| Job | Values | Rule |
|---|---|---|
| Brand / surfaces | parchment `#F2EFE6`, ivory `#FAF9F4`, forest `#173D35`, obsidian `#14231F` | never encode data |
| Categorical series | light `#008C7E #C4562F #3D62B5 #B68A00 #A04C9A` · dark `#2BB3A3 #E07A55 #7398E6 #BE9019 #C77BC0` | fixed order; validated with the dataviz validator (lightness, chroma, CVD, normal-vision floor, contrast — all pass on both surfaces) |
| Diverging (SPI, anomalies) | `#9E3D2B → #A9AAA2 → #1F6B62` | dry ↔ grey ↔ wet; same stops in `charts/scales.ts` and `backend/app/services/layers.py` |
| Sequential heat (percentiles) | `#3B2620 → #F0B69A` | one hue, terracotta |
| NDVI trend | `#9A4A2C → #A9AAA2 → #2F6B4F` | decline ↔ greening |
| Risk classes | critical `#B84B42`, high `#D77B48`, moderate `#D6AE55`, low `#6C9B78`, unknown `#8C928D` | identical in maps, charts, legends; always with a label |
| Domain character | flood `#2F7A71`, fire `#B85A3D`, drought `#A97C2F`, land `#8A6142` | accents, header drawings, single-series charts on that domain's page — never a second data encoding |

Text contrast (WCAG): `--text-1` 13.8:1, `--text-2` 7.0:1, `--text-3` 4.7:1 on parchment; all status text tokens ≥ 4.5:1 on ivory.

## Cartography

* Basemap **Relief**: Esri dark-grey base at 30 % over obsidian, Esri World Hillshade (dark) on top. **Sentinel-2**: EOX s2cloudless, desaturated and dimmed so overlays read.
* A true 2° graticule (1° when zoomed) with edge coordinate ticks; cursor coordinates in the corner.
* Boundaries in parchment, hover in ivory, selection in terracotta; FIRMS detections sized by FRP.
* The briefing's frontispiece draws the real ADM1 boundaries as an engraving (water lines, graticule) and calls out the driest region from `/drought/summary`.

## Module character

Each module keeps the same grid and components but gets its own header drawing and accent:
flood — river meanders and inundation contours; fire — a thermal detection raster; drought — dry-ground hatching;
land — geological strata; science/platform — a graticule.

## Rules kept from the audit

No decorative chart without served data; descriptive counts say what they count; every figure carries its origin
badge; missing months stay empty (hatched).

## Critique pass (2026-12-14) — rules added

* **Morocco is the subject.** Every map dims land and sea outside the national outline (ADM1 rings dissolved by edge
  cancellation) and draws the border as a light halo.
* **Blocks, not cards.** Panels are ruled sections with a serif title; no rounded white boxes or shadows on the page.
* **Mastheads.** Each hazard module opens with a 3 px rule in its domain colour and an outlined plate numeral
  (II flood, III fire, IV drought, V land).
* **Words are not numbers.** A KPI whose value is a status or an identifier is set in italic serif, smaller.
* **Provenance is typographic.** Origin and maturity marks are mono small caps with a dotted underline, never tinted pills.
* **Quiet chrome.** One mono status line instead of pills; underlined search; square monogram.
* **Nothing empty on screen.** No empty legend/inspection boxes, no "nothing selected" card when a sensible default exists.
