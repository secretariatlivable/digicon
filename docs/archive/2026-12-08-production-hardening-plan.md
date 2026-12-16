> **ARCHIVED, 16 December 2026: complete or superseded. Kept for history.**
>
> This plan was written for the FastAPI + MongoDB architecture. Its 24 commits merged
> in PR #16 (8 Dec 2026). PR #21 (15 Dec 2026) then replaced FastAPI, MongoDB and PayPal
> with Supabase (Postgres + RLS + SQL functions + Edge Functions) and Stripe, so the
> backend tasks were superseded by Supabase equivalents rather than deleted work.
> The patch file of these commits (`digicon-production-hardening.patch`) was removed
> from the repository root: every commit in it is on `main`.
>
> | Task | Status on `main` | Evidence |
> |---|---|---|
> | 1. Install, lockfile, CI, hygiene | Done | `npm ci` in both workflows; lockfile installs clean with npm 11; router `basename` in `src/main.tsx`; stale logs gone; `.worktrees/` ignored |
> | 2. Backend security config | Superseded (Supabase) | No server secret to forget: Edge Functions answer 503 without `STRIPE_*` secrets; CORS via `APP_ALLOWED_ORIGINS`; card limit enforced by the `enforce_card_limits` trigger |
> | 3. Stripe payments | Superseded (Supabase) | `stripe-checkout` / `stripe-payment-status` / `stripe-webhook`: origin allowlist, owner-only status, signed webhooks, idempotent grant; tests in `src/lib/stripeShared.test.ts` and `supabase/tests/` |
> | 4. Account state from the server | Done (Supabase) | `src/lib/account.ts` + tests; source is `profiles` via `apiGet("/auth/me")` |
> | 5. Onboarding single write path | Done | `digicon_complete_onboarding()`; one-screen onboarding |
> | 6. Pricing sells the price book | Done | `src/lib/pricing.ts` + tests; prices from `billing_plans` |
> | 7. Configurable API origin | Superseded | No separate API origin: the SPA talks to Supabase (`VITE_SUPABASE_URL`) |
> | 8. Route code splitting | Done, target met 16 Dec | 26 lazy routes; entry chunk brought under the 700 kB target in the cleanup PR |
> | 9. Documentation | Done 16 Dec | README and `docs/DEVELOPER.md` describe the Supabase architecture |

# DigiCon Production Hardening Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make `secretariatlivable/digicon` installable, deployable and internally consistent, with one backend owning account, plan and payment state.

**Architecture:** FastAPI + MongoDB (`backend/`) is the single source of truth for user data, plan, role, onboarding, cards and payments. Supabase supplies **authentication only** (session + access token sent as `Authorization: Bearer` to `/api`, validated server-side in `lib/auth.py`). The React SPA reaches the API through a configurable base URL.

**Tech Stack:** React 19, Vite 8, TypeScript 7, react-router-dom 7, TanStack Query 5, oxlint; FastAPI, Motor/MongoDB, official `stripe` Python SDK; pytest + mongomock-motor for in-process tests.

**Spec:** Audit decisions from the 2026-12-08 session (recorded here, no separate spec file):
1. Backend: FastAPI + Mongo canonical; Supabase for auth only (Alvin, 2026-12-08).
2. Orphaned pages (`CardsPage`, `ContactsPage`, `SettingsPage`, `AnalyticsPage`, `EcoPage`, `Home`, `Dashboard`) are kept and listed as open items, not deleted (Alvin, 2026-12-08).

## Global Constraints

- Verification bar for every task: `npx tsc -b --noEmit` 0 errors, `npx oxlint` 0 errors **and 0 warnings**, `npx vite build` succeeds. Backend tasks also: `cd backend && python -m pytest tests -q` passes.
- Imports use the `@/` alias. No new state, routing or data libraries.
- Never hard-code status strings or badge colours in components; keep using existing config getters.
- Do not delete files under `supabase/` or the orphaned pages; deprecate in docs only.
- Copy: "Connections" not "leads"; "Relationship Workspace" not "CRM" in user-facing text you write.
- Commit after each task with message prefix `fix:`, `chore:`, `feat:` or `docs:` and the session attribution trailer.
- Install frontend deps with `npx -y npm@11 install` (npm 10 crashes on this tree).

## Review Focus

1. Backend started with no `JWT_SECRET` in production → must refuse to start, not silently sign with `digicon-dev-secret` (Task 2 test).
2. Stripe checkout with `origin_url` set to an attacker domain → 400, never a success URL on that domain (Task 3 test).
3. A signed-in user polling `/payments/status/{id}` for someone else's session → 404 (Task 3 test).
4. Supabase session valid but `/api/auth/me` unreachable → app shows signed-in-but-degraded state, never "paid" and never admin (Task 4 test of `toAccountState(null)`).
5. App deployed under GitHub Pages `/digicon/` → deep links like `/digicon/pricing` resolve (Task 1, `basename`).

---

### Task 1: Install, lockfile, CI and repo hygiene

**Files:**
- Modify: `package.json`, `vite.config.ts` (already changed in worktree: `@emergentbase/visual-edits` removed from devDependencies, loaded optionally during `vite serve` only)
- Regenerate: `package-lock.json` (npm 11)
- Modify: `.github/workflows/verify.yml`, `.github/workflows/deploy-pages.yml` → `npm ci` instead of deleting the lockfile; drop the "different dependency generations" comment
- Modify: `src/main.tsx` → `<BrowserRouter basename={import.meta.env.BASE_URL}>` (Vite base is `/digicon/` on Pages, `/` elsewhere; strip trailing slash if react-router warns)
- Modify: `scripts/preflight.mjs:40` → remove unused `extname` import
- Delete: `typecheck-errors.txt`, `complete-audit.txt` (stale logs of merge-conflict errors that no longer exist)
- Modify: `.gitignore` → add `.worktrees/`

- [ ] **Step 1:** `rm -rf node_modules && npx -y npm@11 install --no-audit --no-fund` → produces a fresh lockfile, exit 0.
- [ ] **Step 2:** `rm -rf node_modules && npx -y npm@11 ci` → exit 0 (proves lockfile matches package.json).
- [ ] **Step 3:** Apply the file edits above.
- [ ] **Step 4:** Run the verification bar → all clean, oxlint `0 warnings`.
- [ ] **Step 5:** `GITHUB_ACTIONS=true npx vite build && grep -c '/digicon/assets' dist/index.html` → ≥1.
- [ ] **Step 6:** Commit `chore: reproducible install, npm ci in CI, router basename, remove stale logs`.

### Task 2: Backend test harness and security configuration

**Files:**
- Create: `backend/tests/__init__.py`, `backend/tests/conftest.py`, `backend/tests/test_security_config.py`
- Create: `backend/lib/settings.py`
- Modify: `backend/lib/auth.py`, `backend/server.py`, `backend/seed.py`
- Delete: `backend/lib/supabase_auth.py` (unused; decodes HS256 with an empty-string default secret)
- Modify: `backend/pytest.ini` → keep existing live tests under `test/`, add `tests` as the in-process suite

**Interfaces:**
- Produces: `lib.settings` module with `APP_ENV: str` (`"production"` | `"development"`, from env `APP_ENV`, default `"development"`), `IS_PRODUCTION: bool`, `JWT_SECRET: str`, `CORS_ORIGINS: list[str]`, `FRONTEND_ORIGINS: list[str]` (same list as CORS_ORIGINS), and `validate_settings() -> None` raising `RuntimeError` with a message naming each missing variable.
- Produces: `tests/conftest.py` fixture `client` → `httpx.AsyncClient` bound to `server.app` via `ASGITransport`, base URL `http://test`; fixture `db` → the mongomock database the app uses; fixture `auth_headers(user_dict) -> dict` that inserts the user and returns a cookie header signed with `settings.JWT_SECRET`.
- The conftest sets `MONGO_URL=mongodb://localhost:27017`, `DB_NAME=digicon_test`, `JWT_SECRET=test-secret` **before** importing `lib.db`, then replaces `lib.db.client`/`lib.db.db` with `mongomock_motor.AsyncMongoMockClient()` before importing `server`.

Rules to implement:
- `validate_settings()` in production requires `JWT_SECRET` (and rejects `"digicon-dev-secret"`), `CORS_ORIGINS` (no `*`), `SUPABASE_URL`, `SUPABASE_ANON_KEY`. Called from the FastAPI `lifespan` before `yield`.
- CORS: `allow_credentials=True` only with an explicit origin list; if the list is `["*"]` (dev default), `allow_credentials=False`.
- Session cookie: `secure=settings.IS_PRODUCTION`, `samesite="lax"`.
- Remove the scaffold endpoints `GET /api/`, `GET/POST /api/status` and the `StatusCheck` models from `server.py`.
- `seed.py`: password from env `SEED_PASSWORD`; exit with an error if it is unset or if `IS_PRODUCTION`.
- `FREE_LIMITS = {"cards": 2}` in `lib/auth.py` (matches the public pricing page and `STARTUP_MAX_CARDS = 2`).

- [ ] **Step 1: Write failing tests** in `test_security_config.py`:
  - `test_validate_settings_rejects_default_secret_in_production`: monkeypatch env `APP_ENV=production`, `JWT_SECRET=digicon-dev-secret`, reload `lib.settings`; `pytest.raises(RuntimeError, match="JWT_SECRET")`.
  - `test_validate_settings_rejects_wildcard_cors_in_production`: `CORS_ORIGINS=*` → raises matching `"CORS_ORIGINS"`.
  - `test_status_scaffold_removed`: `GET /api/status` → 404.
  - `test_free_user_can_create_second_card_but_not_third`: free user POSTs 3 cards (valid minimal body per `routers/cards.py` model) → 200, 200, then 402 or 403.
- [ ] **Step 2:** `pip install --break-system-packages -r backend/requirements-dev.txt` (created in Task 3; for now install `fastapi==0.141.1 motor==3.7.1 pymongo==4.17.0 mongomock-motor httpx pyjwt python-dotenv pytest pytest-asyncio pydantic email-validator`). Run `cd backend && python -m pytest tests -q` → the 4 tests FAIL. Note: `routers/payments.py` imports `emergentintegrations`, which is not installable; until Task 3 the conftest may stub `sys.modules["emergentintegrations..."]` — remove the stub in Task 3.
- [ ] **Step 3:** Implement the rules above.
- [ ] **Step 4:** `python -m pytest tests -q` → 4 passed.
- [ ] **Step 5:** Commit `fix(backend): fail-closed production settings, CORS, secure cookie, in-process tests`.

### Task 3: Payments on the official Stripe SDK

**Files:**
- Modify: `backend/routers/payments.py`
- Modify: `backend/requirements.txt` → runtime only (fastapi, uvicorn, motor, pymongo, pydantic, email-validator, pyjwt, httpx, python-dotenv, python-multipart, `stripe>=11`); remove `emergentintegrations` and every dev/data tool not imported by runtime code (verify with `grep -rn "^import\|^from" backend/lib backend/routers backend/server.py`)
- Create: `backend/requirements-dev.txt` → `-r requirements.txt` plus pytest, pytest-asyncio, mongomock-motor, black, isort, flake8, mypy
- Create: `backend/tests/test_payments.py`
- Modify: `backend/tests/conftest.py` → drop the emergentintegrations stub; set `STRIPE_API_KEY=sk_test_x`, `STRIPE_WEBHOOK_SECRET=whsec_test`, `CORS_ORIGINS=https://app.example.com`

**Interfaces:**
- Consumes: `lib.settings.FRONTEND_ORIGINS`, test fixtures from Task 2.
- Keeps the existing HTTP contract used by `src/pages/Billing.tsx`: `GET /api/payments/plans`, `POST /api/payments/checkout {plan_id, origin_url} → {checkout_url, session_id}`, `GET /api/payments/status/{session_id} → {session_id, status, payment_status}`, `POST /api/webhook/stripe`.

Rules:
- Checkout uses `stripe.checkout.Session.create(mode="payment", line_items=[price_data from PLANS amount in USD cents], success_url, cancel_url, client_reference_id=user id, metadata={user_id, plan_id})`. Keep the server-side `PLANS` price book unchanged.
- `origin_url` (trailing `/` stripped) must be in `FRONTEND_ORIGINS`; otherwise 400 `"Unsupported origin"`.
- `/payments/status/{id}` requires `current_user`; returns 404 unless `record["user_id"] == user["id"]`.
- Webhook verifies with `stripe.Webhook.construct_event(body, sig, STRIPE_WEBHOOK_SECRET)`; missing secret → 503; bad signature → 400; on `checkout.session.completed` with `payment_status == "paid"` call existing `_grant`.
- Stripe calls are wrapped so tests can monkeypatch `stripe.checkout.Session.create` / `retrieve` and `stripe.Webhook.construct_event`.

- [ ] **Step 1: Write failing tests:** `test_checkout_rejects_unknown_origin` (origin `https://evil.example` → 400), `test_checkout_creates_transaction` (monkeypatched Session.create returns `id="cs_1", url="https://checkout.stripe.com/x"` → 200, DB has `payment_transactions` row with `user_id`), `test_status_hidden_from_other_users` (→ 404), `test_webhook_bad_signature_400`, `test_webhook_paid_grants_pro_once` (two deliveries → user `plan == "pro"`, transaction `payment_status == "paid"`).
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `python -m pytest tests -q` → all pass; `pip install --dry-run -r backend/requirements.txt` → resolves with no errors.
- [ ] **Step 5:** Commit `fix(payments): official Stripe SDK, origin allowlist, owner-only status, installable requirements`.

### Task 4: Frontend account state comes from `/api/auth/me`

**Files:**
- Create: `src/lib/account.ts`, `src/lib/account.test.ts`
- Modify: `src/lib/auth.tsx`
- Modify: `package.json` → script `"test": "vitest run"`

**Interfaces:**
- Produces in `src/lib/account.ts`:
  - `type MeResponse = { id: string; email: string; name: string; role: string; plan: string; title: string; company: string; phone: string; avatar_url: string; networking_goal: string; onboarded: boolean }`
  - `type AccountState = { user: AuthUser | null; plan: PlanId; isPaid: boolean; isActiveSubscription: boolean; isAdmin: boolean }`
  - `function toAccountState(me: MeResponse | null): AccountState`
- `AuthUser.plan` widens to `"free" | "pro" | "business"`. `AuthContextType` keeps every existing field and name so the 27 `useAuth()` consumers compile unchanged.

Rules for `toAccountState`:
- `null` → `{ user: null, plan: "startup", isPaid: false, isActiveSubscription: false, isAdmin: false }`.
- `isPaid = me.plan === "pro" || me.plan === "business"`; `isActiveSubscription = isPaid`.
- `plan`: `"pro"` → `"growth"`, `"business"` → `"enterprise"`, anything else → `"startup"` (interim mapping; flagged in docs).
- `isAdmin = me.role === "super_admin"`; unknown role → `"user"`.

`auth.tsx`: keep Supabase for `session`, `signIn`, `signUp`, `sendPasswordReset`, `signOut`. Replace the `profiles` / `subscriptions` / `business_cards` reads in `loadAccount` with `apiGet<MeResponse>("/auth/me")` (failure → `toAccountState(null)` plus `console.error`). `refreshProfile` re-fetches `/auth/me`. `profile` and `subscription` stay in the context type, set to `null`.

- [ ] **Step 1: Write failing tests** (vitest, node env): `maps pro to growth and paid`, `maps business to enterprise`, `maps free to startup unpaid`, `null is signed-out and never paid or admin`, `super_admin role is admin; "admin" string is not`.
- [ ] **Step 2:** `npx vitest run src/lib/account.test.ts` → FAIL (module missing).
- [ ] **Step 3:** Implement `account.ts` and rewire `auth.tsx`.
- [ ] **Step 4:** Tests pass; verification bar clean.
- [ ] **Step 5:** Commit `fix(auth): derive plan, role and onboarding from the API, Supabase for session only`.

### Task 5: Onboarding writes through the API

**Files:** Modify `src/pages/Onboarding.tsx`

**Interfaces:** Consumes `POST /api/auth/onboarding` (body: `OnboardingRequest` in `backend/routers/auth.py` — read it for exact fields) which also creates the first card; `refreshProfile()` from Task 4.

- [ ] **Step 1:** Remove the `supabase.from("profiles").upsert` and `business_cards` lookup/insert; submit once to `/auth/onboarding`, then `await refreshProfile()` and navigate to `/dashboard`. Remove the now-unused `supabase` import.
- [ ] **Step 2:** `grep -n "supabase" src/pages/Onboarding.tsx` → no matches.
- [ ] **Step 3:** Verification bar clean.
- [ ] **Step 4:** Commit `fix(onboarding): single write path through the API`.

### Task 6: Pricing sells what the backend sells

**Files:**
- Create: `src/lib/pricing.ts`, `src/lib/pricing.test.ts`
- Modify: `src/pages/Pricing.tsx`

**Interfaces:**
- Consumes: `GET /api/payments/plans → PlanOption[]` where `PlanOption = { id: string; label: string; amount: number; period: string }` (same type Billing.tsx uses; export it from `src/lib/pricing.ts` and import it in `Billing.tsx`).
- Produces: `function formatPlanPrice(p: PlanOption): string` → `"$11 / month"`, `"$111 / year"` (no decimals when whole).

Rules: Pricing shows the free tier (2 cards, from `STARTUP_MAX_CARDS`) plus the paid options from `/payments/plans`. A paid CTA navigates signed-in users to `/billing` and signed-out users to `/signup`. Remove `StripeCheckoutButton` and PayPal usage from Pricing (they invoke Supabase Edge Functions that are absent or write state the API never reads). Leave the component files in place.

- [ ] **Step 1: Failing tests:** `formatPlanPrice({amount:11, period:"month"})` → `"$11 / month"`; `{amount:111, period:"year"}` → `"$111 / year"`; `{amount:9.5, period:"month"}` → `"$9.50 / month"`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement and rewire Pricing.
- [ ] **Step 4:** Tests pass; verification bar clean; `grep -rn "StripeCheckoutButton\|PayPalSubscriptionButton" src/pages` → no matches.
- [ ] **Step 5:** Commit `fix(pricing): show and sell the backend price book`.

### Task 7: Configurable API origin and deploy configs

**Files:**
- Modify: `src/lib/api.ts` (`const BASE = (import.meta.env.VITE_API_BASE_URL ?? "").replace(/\/$/, "") + "/api"`), `src/vite-env.d.ts` (declare `VITE_API_BASE_URL?: string`)
- Modify: any other `fetch("/api` call sites (`grep -rn '"/api\|`/api' src`), e.g. `src/lib/blogApi.ts`, to use an exported `apiUrl(path: string): string` from `api.ts`
- Modify: `netlify.toml` (comment block documenting `VITE_API_BASE_URL` and that its origin must be added to CSP `connect-src`), `vercel.json` (unchanged rewrite plus same note in `docs/DEVELOPER.md`), `.github/workflows/deploy-pages.yml` (pass `VITE_API_BASE_URL: ${{ vars.VITE_API_BASE_URL }}`, `VITE_SUPABASE_URL: ${{ vars.VITE_SUPABASE_URL }}`, `VITE_SUPABASE_ANON_KEY: ${{ vars.VITE_SUPABASE_ANON_KEY }}` instead of placeholders)

**Interfaces:** Produces `apiUrl(path: string): string` in `src/lib/api.ts`.

- [ ] **Step 1:** Add `src/lib/api.test.ts`: with `VITE_API_BASE_URL` unset `apiUrl("/cards")` → `"/api/cards"` (use `vi.stubEnv`).
- [ ] **Step 2:** Run → FAIL. Implement. Run → PASS.
- [ ] **Step 3:** `VITE_API_BASE_URL=https://api.example.com npx vite build && grep -l "api.example.com/api" dist/assets/*.js` → match.
- [ ] **Step 4:** Verification bar clean. Commit `feat(deploy): configurable API origin for static hosts`.

### Task 8: Route-level code splitting

**Files:** Modify `src/App.tsx`

Rules: Keep `Landing`, `PublicCard`, `Login`, `Signup` eager. Every other page becomes `React.lazy(() => import("@/pages/X"))` (named exports from `Billing` and `Blog` via `.then(m => ({ default: m.Checkout }))`). Wrap `<Routes>` in one `<Suspense>` whose fallback is the existing loading component in `src/components/ui` (find it; do not create a new one unless none exists).

- [ ] **Step 1:** Record baseline: `npx vite build 2>&1 | grep "index-.*\.js"` (≈1,570 kB).
- [ ] **Step 2:** Implement.
- [ ] **Step 3:** Build: the entry chunk is smaller than 700 kB and there are ≥10 JS chunks (`ls dist/assets/*.js | wc -l`).
- [ ] **Step 4:** Verification bar clean. Commit `perf: lazy-load authenticated and secondary routes`.

### Task 9: Documentation reflects reality

**Files:** Modify `README.md`, `docs/DEVELOPER.md`

- [ ] **Step 1:** README: architecture section states FastAPI + Mongo owns data, plan and payments; Supabase is auth only. Remove claims that are false (e.g. `accessibility-bar-content.txt`, Stripe Edge Function checkout).
- [ ] **Step 2:** DEVELOPER.md: env var table — frontend (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_API_BASE_URL`), backend (`APP_ENV`, `MONGO_URL`, `DB_NAME`, `JWT_SECRET`, `CORS_ORIGINS`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `STRIPE_API_KEY`, `STRIPE_WEBHOOK_SECRET`, `SEED_PASSWORD`); how to run both test suites.
- [ ] **Step 3:** "Open items" section: the seven orphaned pages; deprecated `supabase/functions/*` payment code and `StripeCheckoutButton`/`PayPal*` components; interim plan-id mapping; PayPal not supported by the API; one-time Stripe payment grants a permanent plan (no subscription renewal or expiry); seeded passwords to rotate; Eco feature scope; capture consent UI.
- [ ] **Step 4:** Commit `docs: align README and developer guide with the shipped architecture`.
