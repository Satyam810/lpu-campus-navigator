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

## First load (2026-10-22)

`npm run measure:load` against Cloudflare: cold cache (fresh browser profile), 4× CPU slowdown, Pixel 7 viewport, Chrome DevTools network presets. Old (commit a42dde2) and new (0daa852) deployments measured **interleaved** (old, new, old, new…) so both saw the same machine load; medians of 5 pairs. "Campus map tappable" = the first moment a campus map is drawn and blocks can be tapped (the quick map now; the full map before). "Full 3D map" = MapLibre drawn and accepting gestures.

| Profile | Version | Search usable | Campus map tappable | Full 3D map |
|---|---|---|---|---|
| Fast 3G | before | 3.3 s | 9.4 s | 9.5 s |
| Fast 3G | after | 3.2 s | **3.3 s** | **6.7 s** |
| Fast 4G | before | 1.2 s | 2.5 s | 2.5 s |
| Fast 4G | after | 1.3 s | **1.7 s** | **2.2 s** |

Downloads: 647 KB → 544 KB (MapLibre's core no longer downloaded twice).

**Not met: "map usable under 3 s on Fast 3G".** On Fast 3G (562 ms latency) the connection set-up, HTML and first script take about five round trips (~2.8 s) before any of the app runs, so 3.3 s is close to the floor for a first visit. The spec's budget profile, Fast 4G, is met for both the tappable map (1.7 s) and the full 3D map (2.2 s). Repeat visits will skip the network once the service worker caches the app (M5b).

**Measurement caveat:** this laptop's speed varied a lot during the day (background services); un-interleaved runs an hour apart differed by up to 2×, so only the interleaved comparison above is used. A real mid-range phone is still to be measured (M7).
