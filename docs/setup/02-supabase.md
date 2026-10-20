# Account setup 2: Supabase (staging + production) for M4

Goal: two separate Supabase projects (the database, logins and file storage):
**staging** for testing and **production** for real users, plus the few
settings GitHub needs to update them automatically. About 30 minutes. Free plan.

> **Golden rule:** never paste a key, password or token into chat, an issue, or
> any file in this repo. Each value below says exactly where it goes. If one ever
> leaks, tell Claude "a key leaked" (without the key) and we rotate it.

## Step 0: finish Cloudflare first (needed before M4)

Cloudflare dashboard → profile icon (top right) → **My Profile** → **Authentication**
→ turn on **two-factor authentication** (authenticator app). Save the recovery
codes in your password manager.

## Step 1: Supabase account with 2FA

1. Go to https://supabase.com/dashboard and sign up. "Continue with GitHub" is
   fine, because your GitHub account is protected.
2. Turn on 2FA: avatar (top right) → **Account preferences** → **Security**
   (or **Multi-factor authentication**) → **Add new app** → scan with your
   authenticator app. Save the recovery codes in your password manager.

## Step 2: create the two projects

Do this twice, once per row:

| Project name | Purpose |
|---|---|
| `lpu-navigator-staging` | testing, preview deploys, policy tests against real hosting |
| `lpu-navigator-production` | real users |

For each one, click **New project** and fill in:
- **Organization:** your personal organization.
- **Name:** from the table.
- **Database password:** click **Generate a password**, copy it **straight into
  your password manager** (entry name e.g. "Supabase staging DB password"). Don't
  save it anywhere else.
- **Region:** **South Asia (Mumbai)**, the closest to Punjab, so the fastest for users.
- **Plan:** Free.

Click **Create new project** and wait ~2 minutes.

Free plan notes:
- You get exactly **two free projects**, so these two use your allowance.
- Free projects **pause after about a week with no activity** (to verify on
  Supabase's current pricing page). The M4 health check (every 30 minutes) keeps
  them active. If one pauses, open it in the dashboard and click **Restore**.

## Step 3: GitHub settings that let CI update the databases

### 3a. A Supabase access token (lets CI apply database changes)
1. Supabase: avatar → **Account preferences** → **Access Tokens** → **Generate new token**.
2. Name it `github-actions-lpu-navigator`, and set an expiry date if offered (1 year).
3. Copy it **once** and put it straight into GitHub, without saving it anywhere else:
   GitHub repo → **Settings** → **Secrets and variables** → **Actions** →
   **New repository secret** → Name `SUPABASE_ACCESS_TOKEN`, Secret: paste → **Add secret**.

### 3b. Two GitHub environments (staging and production)
GitHub repo → **Settings** → **Environments** → **New environment**:

1. Name `staging` → **Configure environment**.
   - Under **Environment secrets** → **Add environment secret**:
     `SUPABASE_DB_PASSWORD` = the staging database password (copy from your password manager).
   - Under **Environment variables** → **Add environment variable**:
     `SUPABASE_PROJECT_REF` = the staging project ref. This is not secret: it's
     the part of the project URL after `/project/`, also shown under
     Supabase → project → **Settings** → **General** → **Project ID**.
2. Name `production` → same two values, but from the **production** project.
   - Under **Deployment branches and tags**, choose **Selected branches** → add `main`.
     Production deploys only run when you start them by hand from `main`
     (required reviewers need GitHub Enterprise on private repos).

### 3c. A third environment for the nightly backup
The backup runs unattended at night, so it can't use `production` (which waits
for your approval). Create environment `backup` (no required reviewers) with:
- secret `SUPABASE_DB_PASSWORD` = the **production** database password
- variable `SUPABASE_PROJECT_REF` = the **production** project ref
- variable `BACKUP_AGE_RECIPIENT` = your backup **public** key (step 3d)

### 3d. Backup encryption key (only you can open backups)
1. Download `age` for Windows from https://github.com/FiloSottile/age/releases
   (file `age-v…-windows-amd64.zip`), unzip it into a folder like `C:\tools\age`.
2. In that folder, run `age-keygen -o lpu-backup-key.txt`. It prints a line
   starting with `Public key: age1…`.
3. The `age1…` public key goes in GitHub: environment `backup` → variable
   `BACKUP_AGE_RECIPIENT`. (It is public: it can only lock, not unlock.)
4. Open `lpu-backup-key.txt`, copy the line starting with `AGE-SECRET-KEY-` into your
   password manager (entry "LPU backup private key"), then **delete the file**.
   Never put this line in the repo, chat, or GitHub. Without it, backups can't be
   opened, so keep a second offline copy (e.g. printed and stored safely).
5. Turn the backup on: GitHub repo → **Settings** → **Secrets and variables** →
   **Actions** → **Variables** tab → **New repository variable** →
   name `BACKUP_ENABLED`, value `true`. (Until this exists, the nightly run just
   says "Backup not configured yet" and succeeds.)
6. Run it once by hand: **Actions** → **Nightly backup** → **Run workflow**. When it
   is green, its summary ends with "Production unlocked: verified backup at …".
   Only then can campus data be published or imported into production.

### 3e. Public values for the hourly health check
GitHub repo → **Settings** → **Secrets and variables** → **Actions** → **Variables**
tab → **New repository variable** (all public values):
- `STAGING_SUPABASE_URL`, `STAGING_SUPABASE_PUBLISHABLE_KEY`
- `PRODUCTION_SUPABASE_URL`, `PRODUCTION_SUPABASE_PUBLISHABLE_KEY`
- `PRODUCTION_SITE_URL` = `https://lpu-campus-navigator.pages.dev`

The URL and publishable key are under Supabase → project → **Settings** → **API Keys**.
Each run calls the database of each project, which also keeps free projects active.

## Step 4: tell Cloudflare where the packs live
Cloudflare → Workers & Pages → **lpu-campus-navigator** → **Settings** →
**Variables and Secrets** → **Add**:
- **Production** environment: `SUPABASE_URL` = production project URL (type: plain text)
- **Preview** environment: `SUPABASE_URL` = staging project URL (type: plain text)

This is public. It lets `/packs/*` on our site serve the published pack.

## What goes where (reference)

| Value | Secret? | Where it goes | Where it never goes |
|---|---|---|---|
| Project URL (`https://<ref>.supabase.co`) | No | `.env.local` on your computer (staging), Cloudflare Pages env vars (from M6) | chat |
| Project ref | No | GitHub environment variable `SUPABASE_PROJECT_REF` | — |
| **Publishable key** (`sb_publishable_…`) | No, public by design (RLS protects data) | `.env.local` (staging), Cloudflare Pages env vars (from M6) | chat |
| **Secret key** (`sb_secret_…`) / legacy `service_role` | **Yes, full access** | **Nowhere.** Supabase gives it to our Edge Functions automatically. | `.env`, Cloudflare, GitHub, chat, code |
| Database password | **Yes** | password manager + GitHub environment secret `SUPABASE_DB_PASSWORD` | `.env`, chat, code |
| Access token | **Yes** | GitHub repository secret `SUPABASE_ACCESS_TOKEN` only | anywhere else |
| Backup private key | **Yes** | your password manager only (offline copy recommended) | GitHub, chat |

### Your local `.env.local` (only when Claude asks, for the admin screens in M6)
1. In the repo folder, copy `.env.example` to a new file named `.env.local`.
2. Fill in the two **public** staging values from Supabase → staging project →
   **Settings** → **API Keys** (URL and **Publishable key**).
3. `.env.local` is git-ignored (a test checks this), and CI's secret scan
   checks every commit.

## When you're done, tell Claude
"Supabase staging and production are created, 2FA is on, GitHub secrets are
added." Don't include any values. Claude will check that CI can reach staging
without seeing any secret.
