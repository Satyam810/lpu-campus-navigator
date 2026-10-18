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
   - Also tick **Required reviewers** and add yourself. CI will then wait for
     your click before changing production.

### 3c. Backup encryption key (for the nightly backup)
Claude will give you a one-line command when M4 reaches backups. It creates a key
pair on your computer. The **private** half goes only in your password manager,
and only you can decrypt backups. The **public** half goes in GitHub as an
environment variable `BACKUP_AGE_RECIPIENT` (public by design).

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
