# Account setup 1: GitHub and Cloudflare Pages (needed to finish M1)

**Status (2026-10-18): done.** Repo: https://github.com/Satyam810/lpu-campus-navigator (private). Live: https://lpu-campus-navigator.pages.dev. Still open: turn on two-factor login on Cloudflare **before M4**.

Goal: every push runs the automatic checks (CI) on GitHub, and every branch gets
its own preview website on Cloudflare. About 15 minutes. Free plans are enough.
You never need to give Claude a password or token.

## Part A — GitHub repository

Your GitHub CLI is already logged in as **Satyam810** on this computer.

**Option 1 (easiest): let Claude do it.** Tell Claude "create the GitHub repo and
push". Claude will run:

```bash
gh repo create lpu-campus-navigator --private --source . --remote origin --push
```

**Option 2: do it yourself.**

1. Open https://github.com/new
2. Repository name: `lpu-campus-navigator`. Choose **Private** for now (you can make
   it public later). Do **not** tick "Add a README", ".gitignore" or "license".
3. Click **Create repository**, then in this folder run:

```bash
git remote add origin https://github.com/Satyam810/lpu-campus-navigator.git
git push -u origin main
```

4. Open the repo's **Actions** tab. A run called **CI** should start and turn green
   in about 3 minutes.

**Recommended:** Settings → Branches → Add branch ruleset for `main` → tick
"Require status checks to pass" and pick both CI jobs. This stops broken code
from reaching `main`.

## Part B — Cloudflare Pages (preview URLs)

1. Sign up or log in at https://dash.cloudflare.com (email + password; turn on
   two-factor login in your profile).
2. Go to **Workers & Pages → Create application**, choose the **Pages** tab, then
   **Connect to Git**. (If you only see Workers options, look for the link
   "Looking to deploy Pages? Get started".)
3. Authorise GitHub. When asked which repositories Cloudflare may see, choose
   **Only select repositories → lpu-campus-navigator** (least access).
4. Build settings:
   - Production branch: `main`
   - Framework preset: `None`
   - Build command: `npm run build`
   - Build output directory: `dist`
   - Environment variable: `NODE_VERSION` = `24`
5. Click **Save and Deploy**. After about 2 minutes you get an address like
   `https://lpu-campus-navigator.pages.dev`. Every other branch or pull request
   gets its own preview address automatically.
6. Send Claude the `.pages.dev` address. Claude will check the live site
   (including the cache headers from `public/_headers`) and record it.

## What not to do

- Don't paste any key, token or password into chat or into a file in this repo.
- Don't add "API tokens" in Cloudflare for this step; the Git connection needs none.
