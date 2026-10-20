# Runbook (one page)

Owner: Satyam. Keep this page short; details live in `docs/setup/` and `docs/decisions.md`.

## Calendar: things that expire

| Date | What | How |
|---|---|---|
| **2027-01-10** (rotate before **2027-01-17**) | Supabase access token `github-ci-legacy` (90 days from 2026-10-19) | Supabase (account `team.satyamvatsa`) → avatar → Account preferences → Access Tokens → generate a new token → GitHub → Settings → Secrets and variables → Actions → `SUPABASE_ACCESS_TOKEN` → **Update** → delete the old token. Then re-run the last "Deploy Supabase" run to confirm. |

When the token expires, deploys and backups fail with HTTP 401/403 and GitHub emails you.

## Before the first production data: set up backup (step A)

Production is **locked** for publish and import until backups work. The database
itself refuses (staging is not affected). To unlock, do
`docs/setup/02-supabase.md` steps 3c and 3d (environment `backup`, age key,
`BACKUP_ENABLED=true`), then run **Actions → Nightly backup** by hand once. Its
summary must end with "Production unlocked: verified backup at …". Until then the
nightly run says "Backup not configured yet" and stays green.

## Everyday tasks

- **Deploy to staging:** merge a PR into `main` (automatic), or add the `deploy:staging` label to an open PR.
- **Deploy to production:** GitHub → Actions → **Deploy Supabase** → **Run workflow** → branch `main`, target `production`.
- **Check health now:** GitHub → Actions → **Health check** → **Run workflow**.
- **Publish campus data / roll back:** admin screens (M6). Until then: `publish-pack` Edge Function (see `scripts/supabase-smoke.ts` for the calls).

## When something breaks

| Symptom | First step |
|---|---|
| Health check email | Open the failed run: it names the check (database, manifest, pack, cache headers) and the project. |
| Deploy fails with 401/403 | Token expired or wrong: see the calendar above. The deploy log prints only HTTP status codes. |
| Supabase project paused | Supabase dashboard → project → **Restore**. Then check why the hourly health check stopped. |
| Users see old campus data | Check `/packs/pack-manifest.json` on the site; roll back or republish. |
| Bad publish | Roll back to the previous version (one call); the old pack file is kept. |
| Publish/import says "Production is locked until backups are set up" | Expected before step A: do the section above. After step A, check the last Nightly backup run. |
| Lost data | Restore the latest nightly backup (Actions → Nightly backup → artifact) with your age private key. |

## Restore a backup (practice once per release)

1. Download the newest `lpu-db-backup` artifact from Actions → **Nightly backup**.
2. Decrypt: `age -d -i <your private key file> -o backup.tar.gz lpu-db-YYYY-MM-DD.tar.gz.age` (take the key from your password manager into a temporary file, delete it afterwards).
3. Ask Claude to restore it into staging first and compare.
