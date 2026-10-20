# LPU Campus Navigator — Release 1 Plan (outcome-based)

> **For agentic workers:** Use superpowers:subagent-driven-development or superpowers:executing-plans. Work milestone by milestone. **You choose the internal design** (file layout, function names, helper libraries, data structures). The spec says *what* and *why*; this plan says *in what order* and *how we know it's done*. Use TDD. Commit after each milestone.

**Goal:** Ship R1 "Reliable Campus Discovery" as defined in the spec §4.

**Spec (read first, it is the source of truth):** `docs/superpowers/specs/2026-10-18-lpu-campus-navigator-design.md`

**Stack (fixed):** Vite · React · TypeScript strict · MapLibre GL · PMTiles · Supabase (Postgres/PostGIS, Auth, Storage, Edge Functions) · Vitest · Playwright · PWA via Workbox. Use current stable majors. Anything else is your call; record significant choices in `docs/decisions.md` (one line each: choice + reason).

## R1 at a glance — what a user gets

**The promise of R1:** *"Scan a board or open the link, find any block or room in seconds, and see exactly how to walk to the right door."*

**A visitor or student can:**
1. Open the app from a link or QR board, with no install (and optionally add it to the home screen).
2. See LPU as a clean map with 3D buildings, switchable to 2D.
3. Search by block (`34`, `block 34`, `b34`), room (`34-201`), name, nickname or category (Food, ATM, Washroom, Admissions, Library, Uni Mall).
4. Open a place card: name, block number, open/closed (or "hours unverified"), verified or "approximate" badge, and exactly where directions end (entrance + "Room 201 is on floor 2").
5. Pick a start point: GPS dot with honest accuracy ("±12 m"), a QR board (exact), or tap on the map.
6. See the walking route to the right entrance with distance and minutes, plus clear reasons when no route is possible.
7. Keep using it with weak or no internet after the first visit.
8. Send feedback in one tap.

**A volunteer can:** log in by email link, get a zone, and confirm or fix items one by one (✅ / ✏️ / ❌ + photo).

**Satyam (admin) can:** import OSM data, resolve disputed items, see data quality, publish a new map version safely, roll back, and print QR boards.

**Not in R1** (so nobody expects it): turn-by-turn live navigation, rerouting, indoor directions, drawing editor, Hindi, share links, events, public "report" button, accessible-route mode.

**Screens in R1:** Home map · Search results · Place card · Route preview · Start picker · QR landing · First-open welcome · About/Privacy · Offline banner · Error/Retry · Verify mode · Admin: review, data quality, publish/history.

## Product quality bar ("SaaS-level, not a template")

- **Own design system:** design tokens (colour, type scale, spacing, radius, elevation, motion) defined once; a small component kit (bottom sheet, search field, chips, cards, buttons, toasts, badges) used everywhere. No default template look, no generic gradients, no placeholder copy. Use the `frontend-design` skill for direction. The map is the hero; the UI stays quiet and readable outdoors in sunlight (high contrast).
- **Feel:** bottom sheets with drag, smooth camera fly-to, skeleton states instead of spinners, instant search feedback, motion ≤ 250 ms and respects `prefers-reduced-motion`.
- **Copy:** short, specific and friendly, written for a nervous first-time visitor. Every error says what happened and what to do next.
- **Permission priming:** explain *why* location is needed before the browser asks; if refused, the app still works fully.
- **Trust and legal:** clearly marked as an **independent student project, not an official LPU service** (until the university adopts it); no LPU logos; privacy page; OSM and basemap attribution.
- **Shareability:** proper app icon, splash, install prompt at the right moment (after a successful search, not on first load), and a social preview image so the link looks good in WhatsApp.
- **Observability from day one:** error tracking (Sentry) with location scrubbing, so real-user crashes are seen and fixed fast.

## Non-negotiables (the only hard rules)

1. **Privacy:** the user's precise location never leaves the device. Prove it with a test.
2. **Security:** RLS on every table; service-role key never in client code or git; admin/verifier actions checked server-side.
3. **Honest data:** never present unverified data as verified (spec §6.3). Never invent LPU map data — test fixtures must be clearly synthetic.
4. **Safe publishing:** invalid data can't be published; users always get a complete old or complete new pack; rollback works.
5. **Core is UI-free:** routing, search, hours, validation and pack logic must run and be tested without a browser, and be reusable by the server for validation.
6. **Graceful failure:** every failure state the spec lists has a clear message and a way forward. No blank screens, no dead ends.
7. **Budgets:** spec §12 performance budgets; all strings via i18n (English only in R1).

Beyond these, improve on the spec where you see a better way. If you deviate from it, write down why in `docs/decisions.md`.

## Milestones and "done when"

**M1 — Foundation** ✅ **Done 2026-10-18**
Done when: app builds and deploys to a preview URL; CI runs lint, type-check, tests, build and a mobile E2E smoke test; the core-is-UI-free rule is enforced automatically.
> **Verified:** live at https://lpu-campus-navigator.pages.dev (Cloudflare Pages, auto-deploys from `main`). GitHub CI green on both jobs (audit, format, lint, types, core boundaries, 20 unit tests, build; Playwright on Pixel 7). The same 5 smoke tests plus 2 header tests passed **against the live site**: page loads without errors, trust disclaimer shown, no requests to any other origin, no axe violations, no sideways scroll, security headers (`no-referrer`, `nosniff`, `DENY`, geolocation self-only) and immutable asset caching. The UI-free rule was proven to fail the build when a core file imports React. Not testable yet: manifest/pack/tile cache headers on real files (none published until M4; the rules exist and are unit-tested).


**M2 — Campus data core** ✅ **Done 2026-10-19**
Pack format, loading with versioning/caching/fallback, opening hours (Asia/Kolkata, exceptions, closures, reliability), validation, navigability.
Done when: tests cover every rule in spec §6–§7 and §12 "pack compatibility", including: first visit with no network → clear "unavailable" result; bad or incompatible update → keeps last good pack; host timezone doesn't change hours results.
> **Verified:** 185 unit tests (162 core) green locally and in GitHub CI; core coverage 98.9% statements, 92.6% branches, 100% functions (CI gate: 90%). Loader: first visit offline → `unavailable`; bad/truncated/tampered/HTML/incompatible update → keeps last good pack; rollback followed; storage failures handled. Hours: same answers under 5 device timezones (mutation-checked). Validation: every §7/§11 rule plus edge-length check; 5,000-node pack validated in ~60 ms. Navigability: strict ground-truth rule with reasons. Added on request: real 404s for missing `/packs`, `/tiles`, `/assets` files with `/q/*` still serving the app (13/13 live checks on pages.dev), and reload-once recovery for stale code chunks. Not yet covered: see the M2 report (browser storage/fetch adapters and a real-browser chunk-reload test come in M5; OSM import and verification rules in M4).


**M3 — Routing and search** ✅ **Done 2026-10-19**
Done when: routes go to the best usable entrance, respect access and reliable closures, explain failures (all closed / no public entrance / unreachable / off campus), and meet < 20 ms on a ~5,000-node graph. Search handles block and room numbers (format configurable, as data), typos, aliases, messy input (empty, spaces, Devanagari, emoji, very long) without errors, and says where navigation ends (spec §9).
> **Verified:** 290+ core unit tests green; core coverage ~98% statements, ~92% branches. Routing: best usable public entrance, access rules, confirmed closures, reliable hours avoided but never blocking alone, every failure reason tested; A* equals a reference Dijkstra on a 5,041-node grid; **median ~1 ms, p95 ~4 ms per route** (budget 20 ms, measured in Node on the dev machine; phone check in M7). Search: block, room (confirmed LPU format, including "34201" and "b34-201"), names, Hindi names, aliases, dictionary/Hinglish, categories, prefixes, typos, messy input; every result states where directions end; **median ~0.5 ms, p95 ~4 ms on 2,000 items** (budget 50 ms). Planted-bug checks confirmed the A* and ranking tests catch real mistakes. Not yet: real-data search evaluation (M7), field-tuned snap/arrival distances, Hindi and real nicknames (data).


**M4 — Backend** ✅ **Done 2026-10-20, with 2 open items** (PR #2, merged)
Prerequisite (Satyam): turn on two-factor login on Cloudflare, and create the Supabase staging project with 2FA.
Schema, RLS, roles, volunteer verification rules (two agreeing confirmations → verified; conflict → disputed), anonymous search stats, non-destructive OSM import, atomic publish and rollback.
Also: health check (scheduled manifest + pack check) and nightly backup with a tested restore (moved here from M7, 2026-10-18).
Done when: automated policy tests prove who can and can't do what; import never overwrites manual fixes or verified rows; a publish with validation errors changes nothing; manifest uploads use `no-cache` and pack uploads are immutable.
> **Verified:** 92 database tests in PGlite (Postgres 17 + PostGIS): RLS for every role, verification rules, import (never overwrites locked or verified rows, never deletes), publish (invalid data changes nothing; manifest failure rolls back), rollback, health_check and metrics permissions. Planted security holes and a skipped validation were caught. **11/11 end-to-end checks on a real Supabase stack in CI** (migrations + RLS on the real platform, anon refused, volunteer 403, no-login 401, publish v1, loader reads it, invalid publish 422 with nothing changed, v2 then rollback to v1, stats, health check). Branch preview on Cloudflare passes 13/13 live checks with the new /packs function. **Staging (2026-10-20):** migrations + functions deployed by CI, 10/10 read-only deployed checks; branch preview proxies packs (`x-pack-proxy: configured`); branch protection on `main` with 4 required checks; health-check variables set. **Production is locked** by the database for publish and import until a backup + restore test succeeds (migration 0900).
>
> **Open items (both stay R1 release gates):**  
> (a) **Backup setup, step A** (`docs/runbook.md`): environment `backup`, age key, `BACKUP_ENABLED=true`, one green manual run. Until then production refuses campus data.  
> (b) **Real LPU import**: waits for Satyam's manual boundary file (`lpu-boundary-manual.geojson`), his review of the rendered map, then a dry run summary and his go-ahead.


**M5 — The app** (split 2026-10-20 at Satyam's request; review on his phone after M5a)

**M5a — Design kit, map, search, place card**
1. Design kit first: tokens (light, dark, and a high-contrast "sunlight" theme) and the component kit (block plate, buttons, search field, chips, badges, result row, bottom sheet, toast, skeleton, map controls, line samples). A hidden kit page (`/kit`) on the preview. **Satyam reviews it (preview link + phone-size screenshots in light, dark and sunlight, with measured contrast ratios) before the map screen is built.**
2. Map screen: static campus placeholder while MapLibre loads, 3D buildings with 2D toggle (auto-2D on weak phones), self-hosted campus basemap, fallback when the map can't load. Staging preview shows a demo campus labelled "Demo data, not LPU"; production shows "Campus data isn't available yet" until real data is published.
3. Search: as-you-type results, block/room numbers, names, aliases, typos; each result says where directions end; unverified results say "approximate".
4. Place card: bottom sheet with name, block, open/closed now (India time), entrances, certainty, Directions button (route itself arrives in M5b).
5. Anonymous search statistics wired to `record-stats` through our own origin (`app_open`, `search`, `search_no_result`, `search_result_tap`): never location, never user identity, no IDs or cookies; no-result terms are cleaned server-side (decisions log 2026-10-19).
Done when: E2E on a mobile viewport covers search → place card, empty and offline-unavailable states; no request contains coordinates or a user identifier; no tile request goes to a third party; contrast ratios of the kit meet WCAG AA (sunlight theme AAA for text); initial JS < 300 KB gzipped with MapLibre lazy-loaded.

**M5b — Start point, route, offline, polish**
Start choice: GPS dot with honest accuracy; **if accuracy is worse than ~30 m, the app suggests "Tap your spot on the map or scan a QR board" instead of only showing a big circle**; tap on map; QR `/q/:code`. Route preview, first-open welcome with permission priming, offline PWA, install prompt (after a successful search), About/privacy page with "independent student project" notice, social preview image.
Feedback: one-tap link to a Google Form Satyam creates (URL set as a build variable). It opens as a plain link: nothing is pre-filled or sent automatically (no location, no identity, no search history).
Done when: E2E tests on a mobile viewport cover: search → route; location denied → still get a route; poor GPS accuracy → the tap/QR suggestion; unknown QR code → friendly notice; offline after reload still works; no request contains the user's coordinates; no tile request goes to a third party while viewing campus. About page states ODbL for the campus pack and the trust disclaimer.

**M6 — Verification and admin**
Verify mode (zones, ✅/✏️/❌, photo with EXIF stripped), review screen for disputed items, read-only data-quality view, publish UI with change summary and rollback, printable QR boards.
Done when: an E2E test runs two volunteers verifying an item through to "verified" and publishing it.

**M7 — Ready for real use**
Search evaluation harness (≥ 95% target, run against real data once collected), route suite from every main gate, Lighthouse and bundle-size gates, real-phone load-time measurement, Sentry with a tested location scrubber, one-page runbook, and a plain-language account-setup guide for Satyam.
Done when: all gates run in CI and `docs/test-reports/` records the first results honestly, including anything not yet met.

## R1 release gate

Real LPU data imported and the gates plus top destinations verified on the ground; search eval ≥ 95% on ≥ 100 real queries; route suite green; offline, privacy and RLS tests green; rollback tested on staging; real-phone check recorded; backup set up (runbook step A) and one backup + restore test green before the first production data (the database refuses production publishes and imports until then). Do not call R1 production-ready until each item is measured.
