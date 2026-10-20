# M5a prototype: test report (2026-10-21)

Clickable prototype at `/prototype` (sample data, not LPU). Tests: `tests/e2e/prototype.spec.ts` (Pixel 7 viewport, Chromium, software WebGL).

| Check | Result |
|---|---|
| Search focuses on tap, shows suggestions, answers `34`, `34-201`, `library` as you type, explains no results | Pass |
| Result → camera flies there (zoom checked) → sheet rises at half with the place card; chips step aside | Pass |
| Sheet: slow drag up lands on full; fast flick down moves one step; tap on handle collapses; arrow keys | Pass locally 4/4; against the live preview 3/4 (one timing flake from the mouse-driven drag under software rendering; CI retries once) |
| Pick a way in → route preview ends there ("Ends at Block 34 east entrance", minutes, metres, dashed-part note); Directions uses the shortest way in | Pass |
| Gates chip lists sample gates; a gate card has no Directions | Pass |
| Every request stays on our origin (no tiles, fonts, trackers) | Pass |
| axe: home, search, place card in light, dark, sunlight; no sideways scroll | Pass |
| Tap targets ≥ 44 px (map labels excluded: they duplicate search) | Pass |
| Reduced motion: camera jumps, no flight | Pass |
| Start-up JS (gzipped) | 88 KB (budget 300 KB); map code 284 KB loads only on the map screen |

## Smoothness under 4× CPU throttling (sheet drag + spring)

Measured with `requestAnimationFrame` intervals in headless Chromium on the dev laptop, CPU throttled 4×, map drawn in **software** WebGL (SwiftShader):

| Run | Frames | Median | p95 |
|---|---|---|---|
| Prototype tests alone | 297–375 | 16.7 ms (60 fps) | 33 ms |
| Whole E2E suite in parallel | 231 | 16.7 ms | 100 ms |
| Against the live preview | 172 | 16.7 ms | 16.7 ms |

The test gate is the median (< 20 ms). The p95 spikes come from the software renderer competing with other test workers; a phone draws the map on its GPU. **Not yet measured: a real mid-range Android phone** (planned for M7, spec §15); until then, "60 fps" is a laptop measurement, not a phone one.
