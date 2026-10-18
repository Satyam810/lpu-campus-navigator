# LPU Campus Navigator

Campus navigation web app (PWA) for Lovely Professional University, Phagwara.
Independent student project, not an official LPU service.

**Live preview:** https://lpu-campus-navigator.pages.dev (auto-deploys from `main`; other branches get their own preview URL)

- Spec: `docs/superpowers/specs/2026-10-18-lpu-campus-navigator-design.md`
- Plan: `docs/superpowers/plans/2026-10-18-lpu-navigator-r1.md`
- Decisions: `docs/decisions.md`

## Run it

Needs Node 24 (see `.nvmrc`).

```bash
npm install
npm run dev          # local dev server at http://localhost:5173
npm run ci           # everything CI checks except E2E
npm run test:e2e     # mobile E2E smoke (first time: npx playwright install chromium)
```

Check the live site with the same tests (plus Cloudflare header checks):

```bash
E2E_BASE_URL=https://lpu-campus-navigator.pages.dev npx playwright test
```

## Layout

- `src/core/` — pure TypeScript logic (pack, search, routing, hours, validation). No React,
  no MapLibre, no browser APIs. Enforced by `npm run check:boundaries` and `tsconfig.core.json`.
- `src/ui/` — design tokens (`tokens.css`) and the component kit.
- `src/features/` — app screens (map, search, place, route, verify, admin).
- `src/i18n/` — all user-facing strings.
- `tests/unit/`, `tests/e2e/` — repo-level tests; unit tests also sit next to the code.

## Licences

Map data © OpenStreetMap contributors. The published campus data pack is a derivative
database released under the Open Database License (ODbL).
