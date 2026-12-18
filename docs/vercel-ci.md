# Vercel CI and Speed Insights

## Vercel CI

Vercel CI runs this repository's checks on Vercel on every push and reports them as a
**Vercel CI** check on the commit or pull request. It reads `turbo.json`: every task tagged
`"ci"` runs, and tasks a change doesn't affect are restored from cache and skipped.

| Task | Script | Why it runs |
| --- | --- | --- |
| `lint` | `oxlint` | Zero errors and warnings is the bar |
| `typecheck` | `tsc -b --noEmit` | Type contract |
| `test` | `vitest run` | Unit tests (no secrets, database or browser needed) |
| `preflight` | `scripts/preflight.mjs` | Every import resolves and every referenced asset exists |
| `build` | `tsc -b && vite build` | The production bundle builds (needs no environment variables) |

**Not moved to Vercel CI**, and kept in GitHub Actions (`verify.yml`):
- Edge Functions type-check (needs Deno, which the Vercel CI image doesn't include)
- Migration and RLS assertions (need a Postgres service container)

The frontend checks run in both places for now. Once Vercel CI has been green for a
while, the `frontend` job in `verify.yml` can be removed and the Vercel CI check made
required in branch protection.

### Turning it on (one time, no terminal)

1. Create a Vercel token: vercel.com/account/settings/tokens → **Create**. Scope it
   to the team that owns the DigiCon project.
2. In GitHub: **Settings → Secrets and variables → Actions → Secrets tab → New repository
   secret**. Name it `VERCEL_TOKEN`.
3. **Actions → Vercel CI settings → Run workflow**, action `enable`. If the DigiCon project
   belongs to a team rather than your personal account, enter the team's slug (the part
   after `vercel.com/` in the dashboard URL).
4. Push any commit, or merge a PR. The first run starts on that push, not before.

Requirements Vercel checks when enabling: the Vercel GitHub App can access this
repository, your GitHub account is connected to Vercel, and you have write access.

To turn it off, run the same workflow with action `disable`.

Vercel CI is in beta and billed per CPU minute (Hobby includes 200 per month).
Cached and skipped tasks cost nothing.

## Speed Insights

`<SpeedInsights />` (from `@vercel/speed-insights/react`) is mounted in `src/main.tsx`.
It reports real visitors' Core Web Vitals to the project's **Speed Insights** tab.
Turn it on once in the Vercel dashboard: project → **Speed Insights** → **Enable**.
Data appears after the next production deployment receives visits.

It is skipped on the GitHub Pages mirror (`*.github.io`), which has no Vercel endpoint.
