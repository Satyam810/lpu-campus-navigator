# Account setup 3: protect `main` (pull requests with green CI only)

Goal: nothing reaches `main` unless it came through a pull request and every CI
check passed. The local pre-push hook already blocks direct pushes from this
computer; this makes GitHub enforce it for everyone.

1. Open https://github.com/Satyam810/lpu-campus-navigator/settings/rules
   (repo → **Settings** → **Rules** → **Rulesets**).
2. Click **New ruleset** → **New branch ruleset**.
3. **Ruleset name:** `protect main`. **Enforcement status:** **Active**.
4. **Bypass list:** leave empty (not even admins skip it).
5. **Target branches:** **Add target** → **Include default branch**.
6. Under **Rules**, tick:
   - **Restrict deletions**
   - **Block force pushes**
   - **Require a pull request before merging** (required approvals: **0**, so you can
     merge your own PRs; the gate is CI)
   - **Require status checks to pass** → tick **Require branches to be up to date
     before merging** → **Add checks** and add these four (type the names; they
     appear after they have run once):
     - `Lint, types, boundaries, unit tests, build`
     - `Mobile E2E smoke`
     - `Secret scan (gitleaks)`
     - `Real Supabase stack (end to end)`
7. Click **Create**.

**If GitHub says rulesets or branch protection need an upgrade** for a private
repository, choose one:
- **GitHub Student Developer Pack** (free GitHub Pro for students):
  https://education.github.com/pack. Apply with your LPU email or student ID.
  This also raises Actions minutes from 2,000 to 3,000 per month.
- **Make the repository public** (Settings → General → Danger Zone → Change
  visibility). Branch protection and unlimited Actions minutes are free for public
  repos. Nothing secret is in the repo (CI's secret scan checks every commit), and
  the campus pack is meant to be public under ODbL anyway.

When done, tell Claude "main is protected". Claude will open a test pull request
to confirm a failing check blocks the merge.
