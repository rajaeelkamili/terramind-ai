# TerraMind visual identity — « PISÉ »

**Strata of earth for strata of evidence.** Pisé is the rammed-earth wall of Moroccan kasbahs: layers of earth
pressed one above the other, each visible in section. TerraMind reads the same way: observations at the bottom,
indicators derived from them, model estimates on top, and every layer shows where it comes from.
It replaces every earlier identity (Basalt Observatory, Atlas, Riso): none of their fonts, colours, layouts or map
styles remain.

## Pop edition (current)
The first PISÉ pass read as academic. The current edition keeps its rules (real data, provenance grammar, no fake
alerts) and adds three moods:
- **Expedition** — the home page opens on a full-screen satellite flight over Morocco (slow camera tour, FIRMS points
  breathing) with one plain sentence computed from the API (« Tanger-Tétouan-Al Hoceïma a soif. »), then four
  illustrated doors, one per hazard, each with one real figure.
- **Command post** — the layer map is a night room: dark sheets, night survey map, a satellite feed of the latest
  FIRMS detections (clicking one flies to it), clearly labelled as a snapshot, not a live stream.
- **Pop** — bright pastels per hazard (sky, coral, butter, mint), Bricolage Grotesque headlines with a marker
  highlight, sticker-like cards with a hard ink shadow, pill buttons, real satellite photos on the home cards.
The opening flies over **3D relief** (MapLibre terrain on the AWS Terrain Tiles DEM, ×1.8 exaggeration, tilted
camera: Rif → High Atlas → Drâa → Saharan south); the graticule is hidden on relief.
All motion (camera tour, pulses, flames, waves) stops under `prefers-reduced-motion`; the tour then shows its
`still` view (the High Atlas) at once, relief included.

**Fire in 3D columns.** In chapter 1 of the Fire page, a toggle in the map caption switches the FIRMS dots to
3D columns: detections counted per 25 km hexagon (`maps/hexbin.ts`, a plain count, provenance *derived*), height
linear in the count so columns compare honestly, colour on the fire-weather ramp, camera tilted 55°. Every
detection lands in exactly one hexagon (unit-tested); the map keeps framing the whole country so isolated southern
detections stay visible. Native MapLibre `fill-extrusion`, no deck.gl. Hidden on mobile with the map caption.

**Page transitions.** Moving between pages cross-fades (old page out in 160 ms, new page in over 260 ms with a 10 px
rise; the top bar stays still), using the browser's View Transitions API — no dependency (`app/viewTransition.ts`).
The target page is preloaded first (`app/routes.ts`, capped at 400 ms) and the transition waits for the new route to
be committed (capped at 800 ms), so the animation lands on the real page. Skipped when unsupported, under
`prefers-reduced-motion`, for same-page anchors, modified clicks, new tabs and external links.

**Region page (`/region/:id`).** Everything known about one of the 12 regions on one Stage page: rain (SPI-3/12,
temperature anomaly, 15-year SPI and annual rainfall charts), fire (FIRMS detections in the region, HDW percentile and
daily series), the flood and land studies that overlap it (or a plain "no study yet"), and its rank among the 12 on
each indicator separately — never a combined risk score. The map follows the chapter; clicking another region opens
its page. Reached from search (accent-insensitive), the home map card, the command post and the Drought/Fire region
views.

**Shareable views.** The address holds the view: chapter, region, indicator, month, display mode, basemap, layers and
A/B comparison (`hooks/useUrlState.ts`, no dependency). Defaults are left out; unknown chapters, regions, layers or
months fall back to the default view. Changes replace the history entry, so Back leaves the page instead of replaying
the scroll. Hover, clicked points, layer opacity and manual pan/zoom are not kept.

**Home cards.** Each hazard card is a real Sentinel-2 photo of one place at two dates (Al Massira 2017/2024, Rif
wildfires 10/15 July 2022, Lake Iriqui Aug./Oct. 2024, Draa palm groves 2018/2025), no illustration. Both dates share
one tone curve (`scripts/home_imagery.py`, files in `frontend/public/home/`). A curtain uncovers the later date when the
card comes into view; the mouse moves it, keyboard focus opens it halfway. Dates and place are always shown, because the
photos illustrate and the figures come from the data. Reduced motion: later photo, still.

**Hazard pages open on the same photos** (`components/kit/HazardPhoto.tsx`, `PageHead photo=`), title over them. The
curtain is a range input: mouse, touch and arrow keys. A click on a home card grows its photo into the page's opening
(shared `view-transition-name: hazard-photo`). Flood shows it only for the Iriqui study area, the place photographed.

## Principles
- **Lime plaster, bitumen ink, one earth pigment per hazard.** Paper #f2eee8, ink #2a2420. Flood = deep oued blue,
  fire = burnt clay, drought = ochre, land = argan olive. AI explanations alone use indigo. There is no alert red and
  no "OK" green: states are written in words, with an icon, so nothing looks like an official warning.
- **The map is the page.** Risk pages are a *stage*: a sticky survey map on one half, numbered chapters on the other.
  The active chapter drives the map (layer, raster, framing). Tool pages are a *dossier*: page head, sticky table
  of contents, ruled numbered sections.
- **Facts, not cards.** Numbers are set in a serif on hairline rows, each with its provenance line
  (observed = solid, derived = hatched, model = dotted) and source/date. No rounded stat tiles, no gradients, no glass.
- **Every page asks its question.** The "?" line under each title comes from `src/app/missions.ts`.
- **Motion has a job.** Route fade, chapter-driven map transitions, series drawing. All of it stops under
  `prefers-reduced-motion`.

## Type
Bricolage Grotesque (optical size and width axes) for titles and figures · Schibsted Grotesk for interface text · Spline Sans Mono
for data, coordinates and provenance · Reem Kufi for Arabic region names. All self-hosted via Fontsource.

## Where things live
| What | File |
|---|---|
| Colour, type, space, motion tokens (CSS) — the only stylesheet with raw colours | `frontend/src/styles/tokens.css` |
| Same tokens for code (charts, MapLibre) | `frontend/src/theme/tokens.ts` |
| Measured WCAG contrast | `frontend/src/theme/CONTRAST.md` |
| Shell: top bar, hazard switch, search (Ctrl K), index sheet | `frontend/src/app/Shell.tsx`, `frontend/src/styles/base.css` |
| Kit: Stage, Chapter, PageHead, Dossier, Sec, Fact, Block, Seg, AiNote, provenance | `frontend/src/components/kit/`, `frontend/src/styles/kit.css` |
| Page-specific layouts | `frontend/src/styles/pages.css` |
| Survey map style (plaster land, hillshade, masked neighbours) | `frontend/src/map/pise.json` |
| Raster palettes served by the API (kept in step with `theme/tokens.ts`) | `backend/app/services/layers.py` (`PALETTES`) |

## Responsive
Stage: map left half ≥ 1200 px; map sticky on top at 46vh below 1200 px, 38vh below 720 px. Dossier TOC becomes a
row of tabs below 1200 px. The layer map's two sheets become drawers below 900 px. The bar drops its labels
progressively; below 760 px the hazard switch scrolls horizontally and the index button carries the rest.
Checked at 1440, 1024 and 390 px with no horizontal overflow.
