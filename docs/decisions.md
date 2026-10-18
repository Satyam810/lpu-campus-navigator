# Decisions

- 2026-10-18: Plan rewritten as outcome-based so the implementer chooses internal design (Satyam's request).
- 2026-10-18: Added to R1: first-open welcome with location permission priming, one-tap feedback link, install prompt timing, social preview image, "independent student project, not official LPU" notice, own design system. Reason: needed for real users and trust.
- 2026-10-18: Error tracking (Sentry with location scrubbing) moved from R3 to R1, so real-user crashes are visible from launch.

## Session 1 (M1 kickoff)

- 2026-10-18: **Campus basemap tiles come from our own host (PMTiles) as the PRIMARY source**, not a fallback. OpenFreeMap is used only for zoomed-out views outside the campus area. Reason: tile requests for the area around the GPS dot would tell a third party roughly where the user is, breaking the privacy rule. Stated on the privacy page; an E2E test (M5) asserts no tile request goes to a third party while viewing campus. Spec §3, §8, §12 updated.
- 2026-10-18: **Cache policy:** `pack-manifest.json` is `no-cache` (always revalidated); `campus-pack-v{N}.json.gz` is `immutable`, 1 year. Reason: a cached manifest would delay new publishes and rollbacks. One shared constant in `src/core/pack/cache-policy.ts`, used by Cloudflare `_headers` now and by `publish-pack` (Supabase Storage upload `cacheControl`) in M4. Tested.
- 2026-10-18: **Time never blocks a route on its own** (phone clocks can be wrong). Verified closed schedules still exclude edges, but if every route is blocked only by hours, the route is shown with a clear "may be closed now" warning instead of failing. Spec §10 updated.
- 2026-10-18: "Approximate — not yet verified" on most results at launch is expected and correct (ground-truth rule §6.3).
- 2026-10-18: **Scope:** Sentry + location scrubber stays in R1. Health check and nightly backup arrive with Supabase in M4. Runbook stays one page. R1 estimate is 4–5 weeks part-time (was ≈ 3).
- 2026-10-18: **Load time:** a fast static campus placeholder is shown while MapLibre loads; load time is measured on a real phone, not assumed.
- 2026-10-18: **React 19** (spec said 18; plan says current stable majors).
- 2026-10-18: **TypeScript 6.0, not 7.0.** TypeScript 7 (native compiler) is current, but typescript-eslint supports only `<6.1`. Revisit when typescript-eslint supports 7.
- 2026-10-18: **Search eval:** R1 release gate is ≥ 100 real queries; 300 remains the target. Spec §9 updated.
- 2026-10-18: **ODbL:** the published campus pack is a derivative of OSM and is published under ODbL; stated on the About page. Spec §7 updated.
- 2026-10-18: **Trust disclaimer** added: independent student project, not an official LPU service; directions may be wrong, follow on-site signs and staff.
- 2026-10-18: **Typeface: Anek Latin + Anek Devanagari** (Ek Type), self-hosted via Fontsource, instead of Inter + Noto Sans Devanagari. Reason: one family designed to match across English and Hindi (no swap in R2); variable width gives condensed map labels; self-hosting avoids third-party font requests (privacy, offline). Spec §16 updated.
- 2026-10-18: **Styling: CSS custom properties (design tokens) + CSS Modules, no Tailwind.** Reason: tokens defined once in `src/ui/tokens.css`; small own component kit; less CSS shipped; plainer to read for a learner. Spec §17 updated.
- 2026-10-18: **Design direction "campus wayfinding signage":** signage-navy `#1B2A4A`, sarson-yellow route `#F4C20D` (route line only), campus ground `#E4EAE6`, position blue `#2B6CB0`, verified green `#1F7A4D`. Certainty is encoded as line style everywhere: solid = verified, dashed = approximate/unverified.
- 2026-10-18: **Single npm package**, `src/core` kept UI-free by a `dependency-cruiser` rule in CI plus core tests running in plain Node (no DOM). How the server reuses `core/validate` is decided in M4.
- 2026-10-18: **Deploy: Cloudflare Pages Git integration** (preview URL per branch) instead of a token-based GitHub Action. Reason: no deploy secrets in GitHub; less for Satyam to set up.
- 2026-10-18: **CI runner pinned to ubuntu-24.04** (not ubuntu-latest, which moves to Ubuntu 26 on 2026-10-19). Reason: Playwright's browser dependencies often lag a new Ubuntu release; revisit once Playwright supports 26.
- 2026-10-18: **M1 live check findings.** (1) Cloudflare Pages serves `index.html` with status 200 for any unknown path (SPA fallback). Good for `/q/:code`, but a missing `/packs/pack-manifest.json` also returns HTML with 200, so the M2 pack loader must treat non-JSON or invalid responses as "unavailable", never trust the status code alone. (2) Cloudflare adds Network Error Logging headers (`Report-To`/`NEL`, failures only, `success_fraction: 0`): when a page load fails, the browser may send Cloudflare a report with the page URL and network details. It never contains GPS coordinates, and our routes don't put coordinates in URLs (R1), but it is a third party, so the privacy page will mention it. It can't be turned off on `*.pages.dev`; turn NEL off if we move to a custom domain.
