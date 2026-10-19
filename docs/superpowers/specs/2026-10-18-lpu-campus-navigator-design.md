# LPU Campus Navigator — Design Spec (v2)

**Date:** 2026-10-18 · **Author:** Satyam (with Claude) · **Status:** Draft for review — nothing is implemented yet

> **How to read this spec.** Every requirement is one of: **[R1]–[R4]** (planned, by release), **[Assumption]** (believed true, not yet checked), or **[To verify]** (must be checked before relying on it). No LPU map data has been verified on the ground yet. Accuracy numbers are **targets**, not measured results.

---

## 1. Goal and success criteria

A production-quality campus navigation web app for **Lovely Professional University (LPU), Phagwara**. Anyone (fresher, parent, visitor, staff) opens a link or scans a QR board, sees the campus map, finds any block, room or place, and gets walking directions to the right entrance, with distance and time.

**Scope rule:** LPU only. No multi-campus abstractions.

**Product success** (measured as described in §15):
- A first-time visitor reaches a verified building entrance without asking anyone, in ≥ 95% of supervised field trials.
- The top search result is correct for ≥ 95% of a curated set of real queries.
- The app stays usable on a low-cost Android phone on a weak 4G connection.
- The data is accurate and maintained well enough that the university can adopt it.

**Adoption success:** real students using it before any pitch; an evidence-based impact report (§14) for the university.

## 2. Users

| User | Needs |
|---|---|
| Visitor / parent | Zero install, simple language (Hindi or English), "take me to Admissions" |
| Fresher | Find blocks, rooms, hostels, mess, Uni Mall; learn the campus |
| Student / staff | Fast room-number search, shortest route between classes |
| Volunteer verifier | Simple checklist to confirm or fix data in their assigned zone |
| Admin (Satyam at launch; later university staff) | Edit, review, publish and roll back map data; print QR boards; see data quality and metrics |

## 3. Platform and key decisions

**Platform:** Progressive Web App (PWA). A website that can be added to the home screen, opens full-screen and works offline. One codebase for Android, iPhone and desktop. It can later be wrapped as a Play Store app (Capacitor) without a rewrite, which is the route to Bluetooth-beacon indoor positioning.

| Decision | Choice | Reason |
|---|---|---|
| Map renderer | MapLibre GL JS | Free, open source, WebGL, fast 3D extrusions, offline-friendly |
| 3D source | Our own data, initialised from OpenStreetMap | Google Photorealistic 3D Tiles have no 3D coverage at LPU (checked in Google Earth on 2026-10-18: flat imagery), forbid offline caching and tracing, and are paid |
| Basemap | Self-hosted PMTiles extract of the LPU area as the **primary** source on campus; OpenFreeMap vector tiles only for zoomed-out views outside campus | Tile requests around the user's dot would reveal their approximate location to a third party (privacy rule). OpenFreeMap ToS (checked 2026-10-14 version) allows offline downloads ≤ 3,000 tiles / 50 MB per area; LPU needs ≈ 400 tiles at z13–18 **[To verify count]**. *(Changed 2026-10-18, see decisions.md)* |
| Positioning | GPS + confidence-aware filtering and map-matching + QR + manual start | The most a browser allows; beacons and camera positioning (VPS) need a native app |
| Routing | A* on the phone | Instant, offline, no server cost |
| Backend | Supabase (Postgres + PostGIS, Auth, Storage, Edge Functions) | Managed, free tier, plain Postgres so it can move to university servers |
| Hosting | Cloudflare Pages (app, PMTiles) + Supabase Storage (campus pack) | Free, global CDN, HTTPS |

## 4. Releases

The order is driven by reliability first: each release must be correct before the next adds features.

**R1 — Reliable Campus Discovery** (target ≈ 3 weeks of build, part-time; field verification runs in parallel)
- Campus map in 2D with simple 3D buildings (extruded footprints; 2D toggle; auto-2D on weak devices)
- Search: blocks, block numbers, room numbers (to building + floor), places, aliases, Hinglish
- Outdoor route preview to a verified entrance: distance, walking time, route line
- Start point: manual (tap map / pick place), QR board, or basic GPS dot with accuracy circle (**no snapping, no live rerouting**)
- QR entry links (`/q/:code`) and a script that generates printable QR boards
- Data import from OSM, validation checks, volunteer verification mode (Verify mode)
- Data fixes in R1 come from: re-running the import, Verify mode answers (move / confirm / doesn't exist), and an admin **review screen** for disputed items. No free-form drawing editor yet.
- Basic publish (atomic, versioned, rollback) and a read-only data-quality view
- English UI, **translation-ready** (every string goes through i18n from day one; Hindi strings added in R2)

**R2 — Live Navigation**
- Admin map editor (draw/edit footprints, entrances, paths, places, landmarks, QR points, schedules, closures)
- Hindi UI
- Shareable place and "meet me here" links
- Confidence-aware positioning and map-matching (thresholds tuned from recorded campus walks)
- Navigation mode: heading-up map, landmark-based turn instructions, rerouting, arrival
- QR-assisted position recovery when GPS is unreliable
- Tested offline mode: app + campus pack + campus basemap, including after restart
- Entrance photos ("look for this door")
- Event mode (temporary pins and routes for convocation, placement drives, fests)

**R3 — 3D and Campus Operations**
- Polished 3D (lighting, landmark highlights, smooth camera)
- Full editor workflow: draft → review → publish, change preview, audit log
- User reports inbox, data-quality dashboard, product metrics dashboard, impact report
- Production monitoring, backups, runbook, security and recovery hardening

**R4 — Advanced Capabilities**
- Indoor navigation where reliable floor-level data exists
- Accessibility-aware route selection (data attributes are collected from R1, §7)
- Detailed 3D landmark models
- University-managed administration and handover
- Further integrations (e.g. timetable) only with a clear user need and official API access

## 5. Architecture

```
┌──────────── Phone / browser (PWA) ─────────────────────┐
│ UI (React, i18n en/hi)                                  │
│  ├─ MapView ──────── MapLibre (lazy-loaded): basemap + campus layer
│  ├─ SearchPanel ──── results, place sheet, share links
│  ├─ RoutePreview / NavigationMode (R2)
│  ├─ Verify mode ──── volunteer checklist (auth: verifier)
│  └─ Admin ────────── editor, validation, publish, dashboards (auth)
│ core/ (pure TypeScript — no React, no MapLibre; unit-tested in Node)
│  ├─ pack ────────── schema, load, validate, cache, version, compatibility
│  ├─ positioning ─── sources (GPS, QR, manual) → filter → map-match → Position{confidence}
│  ├─ routing ─────── graph, A*, access & time rules, instructions
│  ├─ search ──────── index, query parser (room numbers), dictionary, ranking
│  ├─ hours ───────── schedules, exceptions, closures, Asia/Kolkata time
│  └─ validate ────── geometry, connectivity, reachability, hours (shared with server)
│ Service worker (Workbox): app shell, campus pack, campus basemap tiles
└─────────────────────────────────────────────────────────┘
        │ public: read published pack + PMTiles     │ authenticated: admin & verifier APIs
        ▼                                            ▼
┌──────────────────────── Supabase ───────────────────────┐
│ Postgres + PostGIS (§6), Row-Level Security on every table
│ Auth: email login for admins and verifiers (roles §11)
│ Edge functions: publish-pack, submit-report, record-stats, rollback
│ Storage: packs/campus-pack-v{N}.json.gz (immutable) + pack-manifest.json
└──────────────────────────────────────────────────────────┘
```

**Rules:**
- `core/` never imports UI or map code, so it can be tested in Node and reused unchanged in a future native app.
- `core/validate` is the **same code** used by the editor (instant feedback) and the `publish-pack` function (server-side enforcement).
- The public app never talks to the database directly; it reads only the published pack.

## 6. Data model (Postgres + PostGIS, SRID 4326)

### 6.1 Shared provenance columns
Added to `buildings`, `entrances`, `places`, `path_edges`, `landmarks`, `qr_points`:

| Column | Meaning |
|---|---|
| `verification_status` | `unverified` · `field_verified` · `disputed` |
| `verified_at`, `verified_by` | when and by whom it was last field-verified |
| `data_source` | `osm` · `manual` · `volunteer` · `university` |
| `osm_id` | source OSM element (if any), used for re-import matching |
| `locked_fields[]` | fields corrected by hand; re-import never overwrites these |
| `created_at`, `last_updated_at`, `updated_by` | audit basics |

### 6.2 Tables

| Table | Key columns (in addition to §6.1) |
|---|---|
| `buildings` | id, name, name_hi, block_no, aliases[], category, footprint (Polygon), height_m, floors, schedule_id?, description, photo_url? |
| `entrances` | id, building_id, name? (e.g. "Gate 1"), point, kind (main/side/gate/service), step_free (bool?), access (who may walk through: public = visitors+students+staff / students / staff / restricted), vehicle_access? (none/allowed/only; null = unknown), schedule_id?, photo_url? |
| `places` | id, name, name_hi, aliases[], category, point, building_id?, floor?, room_from?, room_to?, **indoor_navigable = false** |
| `path_nodes` | id, point, level (0 = outdoor; reserved for indoor floors) |
| `path_edges` | id, from_node, to_node, kind (road/footway/covered/stairs/ramp/lift/indoor_corridor/floor_transition), length_m, one_way, step_free (bool?), surface?, width_m?, access, schedule_id? |
| `landmarks` | id, name, name_hi, point |
| `qr_points` | id (short code), label, point, heading_deg, building_id? |
| `schedules` | id, name, weekly (json), timezone = 'Asia/Kolkata', verification_status, verified_at |
| `schedule_exceptions` | schedule_id, date_from, date_to, kind (closed/open/special_hours), hours?, reason |
| `closures` | id, target_type, target_id, starts_at, ends_at?, reason, reliability (confirmed/reported) |
| `events` (R2) | id, title, title_hi, point/building_id, starts_at, ends_at, note |
| `room_formats` | id, template (safe template such as `{block}-{floor:1}{room:2}`, never a regex), description, example — the configurable room-number rules (§9) |
| `search_dictionary` | term, maps_to (type + id), kind (alias/nickname/hinglish/abbrev), verification_status |
| `reports` | id, created_at, point?, target_type, target_id?, category, message, status (new/fixed/rejected), handled_by |
| `audit_log` | id, at, actor, action (edit/approve/publish/rollback/role_change), entity, entity_id, diff (json) |
| `pack_versions` | version, schema_version, published_at, published_by, size_bytes, sha256, change_summary, status (live/previous/rolled_back) |
| `metrics_daily` | day, metric, dimension?, value — aggregates only (§14) |
| `profiles` | user_id, role (verifier/editor/reviewer/publisher/admin), display_name |

Notes:
- **Indoor-ready:** `level`, `indoor_corridor`, `floor_transition` and `lift` exist from day one so indoor routing (R4) adds data, not a new engine. In R1–R3 only outdoor edges are published.
- **Accessibility-ready:** `step_free`, `surface`, `width_m` are nullable. `null` means unknown; a route is never labelled step-free unless every edge on it is verified `step_free = true`.
- **Restricted access:** edges and entrances with `access ≠ public` are excluded from public routing.

### 6.3 Ground-truth rule
**Acceptance:** A destination is advertised as *fully navigable* only when the destination entrance and every edge on at least one route from each main gate are `field_verified`. Main gates are an explicit short list in the pack (1–2 chosen on campus, at most 3), and must be gates **visitors may walk through** (access public, not vehicles-only). Otherwise its result shows *"Location approximate — not yet verified"*.

## 7. Campus data: import, verification and quality

**OSM import (repeatable, non-destructive)** — `scripts/import-osm.ts`
1. Fetch buildings, walkable ways and named POIs inside the LPU boundary from Overpass.
2. Convert: footprints; heights (`height`, else `building:levels` × 3.5 m, else 2 floors); path graph (split at intersections, merge nodes within 1 m).
3. Match existing rows by `osm_id`. New rows → inserted as `unverified`. Changed rows → only fields **not** in `locked_fields` update, and only for `unverified` rows; changes to verified rows become a review item instead.
4. Never deletes; elements missing from OSM are flagged for review.
5. Output: an import report (added / updated / flagged).

**OSM licensing:** OSM data is ODbL. The app shows "© OpenStreetMap contributors" on the map and an About page; our derived database is a *derivative database*, so its terms are documented in the repo. **The published campus pack is released under ODbL** and the About page says so (decided 2026-10-18). **[To verify]** remaining ODbL obligations before public launch. Basemap attribution for OpenFreeMap/OpenMapTiles is shown as their docs require.

**Ground-verification workflow**
- Campus split into zones (≈ 10–15). Each volunteer is assigned a zone in **Verify mode**.
- Verify mode shows one item at a time: *"Is this the main entrance of Block 34?"* → ✅ Correct / ✏️ Move it / ❌ Doesn't exist, plus optional photo.
- Two independent confirmations → `field_verified`. Conflicting answers → `disputed` → admin decides.
- Optional, opt-in **GPS trace recording** while walking paths; traces stored for tuning (§8) and deleted after 90 days.
- Priority order: gates → building main entrances → main walkways → top 50 searched destinations → landmarks → everything else.

**Data-quality dashboard** (R1 basic, R3 full): % verified per type; buildings without entrances; disconnected path islands; unreachable destinations; duplicate names or points within 5 m; disputed items; schedules not verified in 180 days (stale); open user reports.

## 8. Positioning

The app never presents a smoothed GPS position as guaranteed-accurate.

**Position object:** `{ lat, lng, accuracy_m, source: gps|qr|manual, confidence: high|medium|low|none, matched_edge?, timestamp }`.

**Pipeline (R1 = steps 1–2 only, R2 = all):**
1. `watchPosition` (high accuracy). Each fix keeps its reported accuracy.
2. Display: dot + accuracy circle. Label *"Approximate (±N m)"* for GPS, *"Exact — QR board"* for QR, *"Chosen on map"* for manual.
3. Quality gating: fixes are weighted by accuracy, not discarded by one fixed cutoff. Stale fixes (> 10 s old) lower confidence. Jumps implying > 8 m/s on foot are treated as outliers unless repeated.
4. Smoothing: constant-velocity Kalman filter in local metres.
5. Confidence-aware map-matching: snap only when exactly one walkway is plausible within the uncertainty radius (and consistent with recent heading). If several are plausible, show the unsnapped position and widen the circle.
6. Heading: compass (`DeviceOrientationEvent`, iOS permission) when slow; GPS course when moving > 1 m/s. If the compass is unavailable or noisy, use north-up.
7. QR fix: exact position + heading, confidence high; uncertainty grows ≈ 1 m per 10 s walked; GPS takes over when its accuracy is better.
8. Recovery: when confidence is *low* for > 20 s, show *"Location unclear — scan the nearest QR board or tap where you are"*.

**Tuning:** All thresholds (staleness, outlier speed, match radius, reroute distance/time) live in one config. Initial values are placeholders; final values come from recorded campus walks (§15.3).

**Failure states with UI:** locating, good, weak, off-campus, permission denied (offer manual / QR), GPS unavailable, compass unavailable.

**Privacy:** precise location never leaves the device. Telemetry and error reporting strip coordinates (enforced by a tested scrubber, §13). Campus basemap tiles come only from our own host, so tile requests never reveal the user's position to a third party; outside campus, OpenFreeMap tiles are used for zoomed-out views and the privacy page says so (tested in E2E).

## 9. Search

- MiniSearch index over buildings, places, landmarks, events and the `search_dictionary`: names (en + hi), block numbers, aliases, categories. Prefix matching, 1-typo fuzzy, synonym expansion via dictionary.
- **Query parser** (`core/search/parse.ts`) using `room_formats` from the pack: `34`, `block 34`, `b34`, `blk-34`, `34-201`, `34 201`, `BH1`. Rooms follow `BLOCK-FLOOR+ROOM` (e.g. `34-201` = Block 34, floor 2, room 01): **confirmed on campus 2026-10-19**, template `{block}-{floor:1}{room:2}`; typed as `34201`, `34 201`, `34-201` or `b34-201`. **[To verify]** ground floor (`34-001` or `34-G01`?) and letter suffixes (`34-201A`?). The rule is data (templates), not code.
- **Ranking:** exact block/room match > dictionary exact > name prefix > fuzzy; verified items ranked above unverified on ties; distance from user as final tie-breaker.
- **Outcome clarity (acceptance):** every result states where navigation ends:
  - *"Directions to Block 34 main entrance. Room 201 is on floor 2 — follow signs inside."*
  - Never implies indoor turn-by-turn unless `indoor_navigable = true` (R4).
- **No-result fallback:** "Did you mean…" suggestions, nearby categories, and "Report missing place".
- **Evaluation:** a curated test set `tests/search-eval.json` (R1 release gate: ≥ 100 real queries; target ≥ 300) (from volunteers, freshers' groups, and later anonymised no-result terms), each reviewed by hand with its expected top result. CI computes top-1 accuracy. **Target ≥ 95%.**

## 10. Routing and directions

- Graph built once from the pack, kept in memory.
- A*, straight-line heuristic. Cost = length / 1.3 m/s; stairs × 1.5; covered walkways slightly preferred.
- **Excluded edges:** `access ≠ public`; confirmed closures active now; schedule closed now (only if the schedule is `field_verified` or university-sourced). Unverified or stale schedules do **not** block a route; instead the route shows *"Gate hours unverified"*. **Time never blocks a route on its own** (the phone clock may be wrong): if the only obstacle is opening hours, the route is still shown with a clear "may be closed now" warning.
- Destination: nearest usable entrance of the target building, or the place point.
- Start: snapped position (R2), or raw/manual/QR point projected onto the nearest edge (virtual split).
- Instructions (R2): turn angles (> 35° turn, > 120° sharp) plus nearest landmark within 40 m: *"Turn left at Uni Mall"*, *"Block 34 main entrance is ahead on your right."* Hindi variants.
- Rerouting (R2): off-route distance and duration thresholds from config, tuned from field data. Arrival radius from config.
- No-route outcome: explain why (e.g. "All entrances closed now — opens 8:00") instead of a generic error.
- Performance target: < 20 ms per route on a mid-range phone.

## 11. Admin, roles and publishing

**Roles** (schema supports all now; launch uses `admin` + `verifier`):
`verifier` (Verify mode only) · `editor` (edit drafts) · `reviewer` (approve changes) · `publisher` (publish/rollback) · `admin` (all + roles). While there is one admin, that person holds every role.

**Editor (R2):** draw/edit footprints, entrances, paths (snap, split, join), places, landmarks, QR points, schedules, closures, events; property panel; per-feature verification status and history.

**Validation** (`core/validate`, run in editor and again server-side in `publish-pack`): valid geometry; every building has ≥ 1 entrance; graph connected (or islands explicitly allowed); every advertised destination reachable from each main gate; schedules parse; no duplicate QR codes; pack schema valid; size budget.

**Publishing:**
1. Editor shows a **preview** and a change summary (added/changed/removed counts, list of affected destinations).
2. `publish-pack` (server, publisher role) re-validates; on any error it refuses.
3. Writes immutable `campus-pack-v{N}.json.gz` with sha256, **then** atomically updates `pack-manifest.json` to point to it. Clients only follow the manifest, so they get the old complete pack or the new complete pack — never a partial one.
4. Previous versions are kept; **rollback** = point the manifest at an earlier version (logged).
5. Every edit, approval, publish and rollback is written to `audit_log`.

**Security:**
- RLS on every table; policies tested automatically (§15).
- All writes go through RLS-checked queries or edge functions that check role server-side. The service-role key exists only in edge functions, never in the browser or the repo.
- Public reports: edge function with per-IP rate limit, length limits, category whitelist; text stored as plain text and always rendered escaped.
- Admin accounts: strong passwords; MFA enabled when Supabase plan allows **[To verify]**.

## 12. Offline and performance

**Offline layers** (each tested separately):
1. App shell — precached by service worker.
2. Campus pack — current version cached; last good version kept.
3. Campus basemap — tiles for the LPU area (z13–18) from the self-hosted PMTiles file (the primary campus source), precached on first visit.

**Cache policy:** `pack-manifest.json` is served `no-cache`; `campus-pack-v{N}.json.gz` is `immutable` with a 1-year max-age. Defined once in `core/pack` and tested.
4. Outside the campus area — online only (stated in the UI).

**Offline UI:** banner "Offline — campus map and directions still work"; About page shows pack version, last update and whether campus tiles are stored.

**Pack compatibility:** each pack has `schema_version`. The app accepts packs within its supported range; if a newer, incompatible pack appears, it keeps the last compatible pack and prompts to refresh the app.

**Performance budgets** (targets; measured on real devices, §15):
- Repeat open < 1 s to usable map; first open on Fast 4G < 3 s to interactive (measured on a real phone; static campus placeholder shown while MapLibre loads).
- Initial JS < 300 KB gzipped; MapLibre and admin code lazy-loaded.
- Campus pack ≤ 1.5 MB gzipped.
- Map pan/zoom ~60 fps on a mid-range phone, ≥ 30 fps on a low-cost reference phone (2D fallback if not met).
- Search < 50 ms; route < 20 ms.
- Lighthouse in CI (Performance ≥ 90, Accessibility ≥ 95, PWA installable) as a regression check only — not proof of real-world quality.

**Reference devices [To verify availability]:** one low-cost Android (~₹8–10k), one mid-range Android (~₹15–20k), one iPhone (any recent).

## 13. Monitoring, reliability and operations

- **Error monitoring:** Sentry (free tier) with a `beforeSend` scrubber that removes coordinates, URLs with coordinates and free text. A unit test asserts no coordinate-like values survive.
- **Operational events (aggregate):** pack download failures, invalid pack rejections, route failures (by reason), version distribution.
- **Health checks:** scheduled GitHub Action every 30 min fetches the manifest and current pack, checks sha256 and schema; alerts Satyam by email on failure.
- **Backups:** Supabase free tier has no automatic backups, so a nightly GitHub Action runs `pg_dump` to a private encrypted storage location; kept 30 days. **Restore is tested** once per release.
- **Environments:** `dev` (local), `staging` (separate Supabase project + preview deploys), `production`. Secrets only in GitHub/Cloudflare/Supabase secret stores.
- **Supply chain:** Dependabot + `npm audit` in CI; lockfile committed.
- **Runbook** (`docs/runbook.md`): deploy, rollback a pack, restore a backup, rotate keys, common failures and fixes, who owns what.

## 14. Product metrics (privacy-conscious)

Aggregate counters only, no user ids, no precise locations, no IPs stored. Retention: daily aggregates 2 years; raw report text 1 year; GPS traces (opt-in volunteers) 90 days.

| Metric | Definition | Limitation |
|---|---|---|
| Search success rate | searches where a result was tapped ÷ all searches | a tap ≠ correct result |
| No-result rate + top no-result terms | searches with 0 results; normalised terms | terms may contain typos |
| Route success rate | routes computed ÷ routes requested, failures by reason | doesn't prove the route was walked |
| Wrong-location reports | reports per category per week | depends on users bothering to report |
| Pack health | download failures, version distribution | — |
| App opens per day | count of app starts | **not unique users**; one person can open it many times |
| Field-trial completion & time to destination | from supervised trials (§15.3) | small samples; reported with sample size |

**Impact report** (R3): one-page PDF from these metrics for university presentations.

## 15. Testing and acceptance

### 15.1 Automated (CI on every push)
- **Unit (Vitest):** all of `core/` — hours/exceptions/timezone, room parser, search ranking, A*, access rules, instructions, Kalman filter, map-matching, validation, pack schema & compatibility, Sentry scrubber. Target ≥ 90% coverage of `core/`.
- **Trace replay:** recorded campus walks as fixtures; assert matched positions stay on the true walkway and reroutes fire only when truly off-route.
- **Search evaluation:** `search-eval.json` top-1 accuracy ≥ 95%.
- **Route suite:** every advertised destination × every main gate: route exists, uses only public verified edges, respects access rules.
- **Database policy tests:** anonymous, verifier, editor, publisher roles each attempt allowed and forbidden actions.
- **E2E (Playwright, mobile viewport):** search → preview; QR deep link; offline after restart; share link; Verify mode; admin edit → validate → publish → rollback; invalid data publish is refused.
- **Accessibility:** axe in E2E; keyboard and screen-reader flows for search and directions.
- **Performance:** Lighthouse CI, bundle size check.

### 15.2 Real devices
Reference devices (§12) on throttled and real campus 4G: open time, fps, search and route time. Results recorded in `docs/test-reports/`.

### 15.3 Supervised field trials
- **Positioning:** walk fixed routes in four environments (open area, between tall blocks, covered walkways, near entrances) with a reference track; record position error (median, 90th percentile) separately from route-following failures.
- **Navigation:** ≥ 40 trials with people new to the destination, across ≥ 10 routes and 3 devices. Success = reaches the correct entrance without outside help. **Target ≥ 95%.** Time to destination recorded.

### 15.4 Production acceptance (before calling any release "production-ready")
1. ≥ 95% top-1 search accuracy on the curated set.
2. All routes in the route suite pass graph-validity and access checks.
3. ≥ 95% navigation completion in supervised trials (R2+).
4. GPS error and route-following failures measured and reported per environment.
5. Offline: cached pack and campus tiles work without connectivity, including after restart.
6. Invalid data is rejected at publish; rollback tested.
7. Role permissions, RLS policies, report validation and location privacy tested.
8. Performance budgets met on reference devices on realistic networks.

All results are documented with sample, devices, routes, method and outcome. Targets are not claims until measured.

## 16. Screens and flow

**Home / Map:** full-screen map over LPU (3D tilt, 2D toggle); search bar ("Search block, room or place"); locate-me, 2D/3D, compass; position dot with accuracy circle and source label; quick chips (Admissions · Uni Mall · Library · Food · ATM · Washroom); language switch (EN/हिं) from R2.

**Search:** live results (< 50 ms) with type, verification badge, distance; no-result fallback.

**Place sheet:** name (en/hi), block no., photo, *Open now / Closed / Hours unverified*, entrances (photo in R2), **where navigation ends** line, buttons: Directions · Share · Report wrong location.

**Route preview:** route line, distance, walking time, "via" landmark, warnings (unverified hours, approximate location); start selector: My location / QR board / Tap on map. R1 ends here (with optional "Show my dot" following). R2: **Start**.

**Navigation mode (R2):** heading-up map; next instruction + distance; remaining time/ETA; reroute toast; "Location unclear" recovery prompt; arrival card with entrance photo; screen kept awake.

**QR entry (`/q/:code`):** start fixed at the board, map oriented to its facing; search opens: "Where do you want to go?"

**Share links (R2):** `/p/:placeId` (place) and `/m/:lat,:lng` (meet-me-here point; coordinates only in the link the user chooses to share).

**Verify mode:** zone map, one item at a time, ✅ / ✏️ / ❌, photo, progress bar.

**Admin:** R1 = review screen for disputed items, read-only data-quality view, publish/rollback. R2–R3 adds: editor; validation panel; preview + change summary; publish/rollback with history; QR board PDF generator (A4/A5, LPU-neutral design); reports inbox; data-quality dashboard; metrics dashboard; events; audit log; roles.

**Visual style:** "campus wayfinding signage": clean, high-contrast, LPU-neutral (no official logos until approved); light and dark; tap targets ≥ 44 px; Anek Latin + Anek Devanagari, self-hosted. Certainty shown by line style: solid = verified, dashed = approximate. A static campus placeholder shows while the map loads. Every screen carries access to the disclaimer: independent student project, not an official LPU service; directions may be wrong.

## 17. Tech stack

Vite · React 19 · TypeScript 6 (strict) · CSS custom properties + CSS Modules · Zustand · react-i18next · MapLibre GL JS · PMTiles · Terra Draw · Turf.js · MiniSearch · Zod · Workbox (vite-plugin-pwa) · Supabase JS · Vitest · Playwright · axe-core · Lighthouse CI · Sentry · ESLint + Prettier · GitHub Actions.

## 18. Changes from the previous spec (v1 → v2)

| Area | Change | Contradiction resolved |
|---|---|---|
| Data | Provenance + verification on every record; non-destructive re-import; quality dashboard; volunteer Verify mode | v1 treated OSM import as one-off truth |
| Positioning | Confidence model; no fixed 30 m cutoff; snap only when unambiguous; thresholds tuned from field data; recovery prompts | v1 fixed thresholds (30 m reject, 15 m/5 s reroute, 12 m arrival) now placeholders in config |
| Indoor | Explicit "navigation ends at entrance" messaging; indoor-ready graph (`level`, corridor/transition edges) | v1 implied room search gave room-level directions |
| Accessibility | Step-free, surface, width, access attributes from day one; never labelled accessible unless verified | v1 had no accessibility data |
| Hours | Schedules, exceptions, closures, timezone, reliability; unverified hours don't block routes | v1 had a single `hours` json field |
| Admin | Roles, server-side validation, audit log, preview, atomic publish via manifest, tested rollback | v1 had publish + history only |
| Offline | Three tested layers; self-hosted campus PMTiles; ToS checked | v1 assumed basemap caching was allowed |
| Ops | Health checks, nightly backups with restore test, environments, runbook | v1 had Sentry only |
| Metrics | Defined metrics with limitations; "app opens" not "daily users" | v1 claimed "daily users" |
| Acceptance | Search eval set, route suite, supervised field trials, real devices | v1 relied mainly on Lighthouse |
| Releases | R1–R4 by reliability; simple 3D and basic GPS dot kept in R1 | review proposed 3D in R3 and GPS in R2 |
| Adoption | Hindi, share links, event mode, entrance photos, impact report | not in v1 |
| Ops scale | Roles designed, single admin at launch; runbook not full incident process | right-sized for a solo builder |
| R1 scope | Admin drawing editor, Hindi UI and share links moved from R1 to R2; R1 data fixes via import + Verify mode + review screen | keeps R1 achievable in ≈ 3 weeks part-time |

## 19. Decisions requiring confirmation

1. **Simple 3D and basic GPS dot in R1** (deviation from the review's ordering).
2. **Self-hosted PMTiles** for the campus basemap, with OpenFreeMap for the wider area.
3. **Volunteer verification** requires volunteers to log in (email); acceptable?
4. **Hindi in R2**, with the app translation-ready from R1 (decided 2026-10-18).
5. **Two confirmations** to mark an item `field_verified` (vs. one trusted verifier).
6. **Room-number format** assumption (§9) — to be checked on campus.
7. **App name and domain** — free `*.pages.dev` address first?

## 20. Satyam's responsibilities (cannot be done by Claude)

1. Create free accounts: GitHub, Supabase (two projects: staging, production), Cloudflare, Sentry. Claude provides exact steps; Claude never handles passwords.
2. Recruit volunteers and run ground verification by zone.
3. Get permission before placing QR boards; print and place them.
4. Arrange reference devices and run supervised field trials (Claude provides the protocol and forms).
5. Approach a faculty mentor / Student Welfare office when R1 is live with real usage.

## 21. Prioritised implementation checklist

**R1**
1. Repo, TypeScript strict, lint, CI skeleton, Cloudflare preview deploys
2. App shell, PWA, i18n framework (English strings), MapLibre lazy-loaded, LPU basemap (OpenFreeMap + PMTiles extract)
3. Supabase staging: schema §6, RLS, roles, policy tests
4. `core/pack`: schema (Zod), load, cache, manifest, compatibility
5. OSM import script (non-destructive) → staging data, import report
6. `core/validate` + basic `publish-pack` (atomic manifest, rollback)
7. Campus layer: footprints, simple 3D extrusion, 2D toggle, auto-2D
8. `core/search`: dictionary, room parser, ranking; search UI; place sheet with "where navigation ends"
9. `core/hours` (schedules, exceptions, closures, timezone)
10. `core/routing`: graph, A*, access/time rules; route preview UI
11. Start selection: manual, QR `/q/:code`, basic GPS dot with accuracy; QR board generator script
12. Verify mode (volunteer login, zones, ✅/✏️/❌, photo)
13. Admin review screen for disputed items + read-only data-quality view
14. Search eval set v1 (≥ 100 queries to start), route suite
15. Real-device check, field verification of gates + top destinations, R1 release

**R2:** admin map editor, Hindi UI, share links, positioning pipeline (filter, confidence map-matching, compass), trace recorder + replay tests, navigation mode, instructions (en/hi), rerouting, recovery prompts, offline layers tested, entrance photos, event mode, field trials.

**R3:** polished 3D, draft/review/publish workflow, audit log UI, reports inbox, full data-quality and metrics dashboards, impact report, Sentry + scrubber, health checks, backups + restore test, runbook, security hardening.

**R4:** indoor pilot (one block), accessibility-aware routing, 3D landmarks, university handover.
