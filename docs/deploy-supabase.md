# Deploying the backend to Supabase

The frontend deploys itself when `main` changes. The Supabase backend
(migrations and Edge Functions) does not: run the **Deploy Supabase** workflow.

## One-time setup

In GitHub, open **Settings → Secrets and variables → Actions → New repository secret**
and add two secrets:

| Name | Where to get it |
| --- | --- |
| `SUPABASE_ACCESS_TOKEN` | supabase.com/dashboard/account/tokens → **Generate new token**. Name it "GitHub deploy". The account must be a member of the organization that owns project `pqjdhquhkuetyomgleul`. |
| `SUPABASE_DB_PASSWORD` | Supabase dashboard → DigiCon project → **Project Settings → Database**. If you don't know it, choose **Reset database password**; the app does not use it, so resetting is safe. |

### Card scanning (optional)

Reading photos of paper business cards needs one more **secret**. Without it,
"Scan card" tells people it isn't set up yet; QR scanning and typing still work.

| Name | Where to get it |
| --- | --- |
| `ANTHROPIC_API_KEY` | console.anthropic.com → **API Keys** → **Create Key**. Name it "DigiCon card scanning". Set a monthly spend limit on the workspace. |

These are optional **variables** (Settings → Secrets and variables → Actions →
**Variables** tab), not secrets:

| Name | Default | Meaning |
| --- | --- | --- |
| `CARD_SCAN_LIMIT_FREE` | `10` | Card scans per month on the free plan. `0` makes card scanning Pro-only. |
| `CARD_SCAN_LIMIT_PAID` | `300` | Card scans per month on paid plans. |
| `CARD_SCAN_MODEL` | `claude-haiku-5-5` | The model that reads the card. |

A blank secret or variable leaves whatever Supabase already has; it never clears it.
Decision record: `docs/adr/0001-business-card-photo-reading.md`.

## Deploying

1. Open **Actions → Deploy Supabase → Run workflow**.
2. Leave the defaults (`deploy`, migrations ✓, functions ✓) and press **Run workflow**.
3. When it's green, the run summary shows what was applied. The last step checks
   the live functions answer with the new build.

Not sure what will change? Run it with **mode = preview** first. It lists the
migrations it would apply and changes nothing.

## What it does

1. Links the project `pqjdhquhkuetyomgleul`.
2. Shows the migration history (local vs live) and the pending migrations.
3. Applies pending migrations (`supabase db push`).
4. Sets the `APP_ALLOWED_ORIGINS` Edge Function secret to the live site, and the
   card scanning secrets that are set in GitHub.
5. Deploys every function in `supabase/functions` (JWT settings from `supabase/config.toml`).
6. Smoke-tests the deployed functions.

Two runs never overlap, and a running deploy is never cancelled mid-migration.

## If it fails

- **"… reached this job empty"**: GitHub didn't pass the secret to the job. Open
  **Settings → Secrets and variables → Actions** and check the **Secrets** tab
  under **Repository secrets**. Secrets saved on the *Variables* tab, under an
  *Environment*, or on the *Codespaces* / *Dependabot* pages are not given to this
  workflow. Re-running an old run is fine: it reads the current secrets.
- **Link fails / "permission"**: the access token's account can't see the
  project. Create the token from an account in the project's organization.
- **"Remote migration versions not found in local migrations directory"**: some
  migrations were applied by hand in the SQL editor, so the history doesn't
  match. Don't force it. Send the "Migration history" step's output to whoever
  maintains the repo; the fix is a one-off `supabase migration repair`.
- **Password authentication failed**: `SUPABASE_DB_PASSWORD` is wrong or was
  reset; update the secret.

## Not covered by this workflow

Auth settings are configured in the dashboard, not here (`supabase/config.toml`
only drives local development). Under **Authentication → URL Configuration**,
the redirect URLs should be only the live site
(`https://digicon.asilvainnovations.com/**`), the GitHub Pages mirror and localhost.
