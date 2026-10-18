# LPU Campus Navigator

Campus navigation PWA for Lovely Professional University. Owner: Satyam.

- **Source of truth:** `docs/superpowers/specs/2026-10-18-lpu-campus-navigator-design.md`
- **Current plan:** `docs/superpowers/plans/2026-10-18-lpu-navigator-r1.md`
- **Decisions log:** `docs/decisions.md` (add a line for every significant choice or deviation from the spec)
- **Live preview:** https://lpu-campus-navigator.pages.dev (Cloudflare Pages, auto-deploys from `main`) · **Repo:** https://github.com/Satyam810/lpu-campus-navigator (private)

You have freedom on internal design. Follow the plan's non-negotiables: privacy (location never leaves the device), RLS + no service key in client, never fake or over-claim LPU data, safe atomic publishing, UI-free core, graceful failures, performance budgets.

Work in milestones, test first, commit often. Satyam is learning: explain decisions briefly in plain language when reporting progress, and tell him clearly when something needs him (accounts, campus fieldwork, permissions).
