# DigiCon Developer Handbook

## Purpose

This document is the engineering-level companion to the root README.

Its purpose is to keep the DigiCon codebase coherent as the product evolves from a digital business-card application into a relationship-management platform.

The guiding system model is:

```text
Identity
   ↓
Share
   ↓
Connect
   ↓
Capture
   ↓
Organize
   ↓
Follow up
   ↓
Measure
   ↓
Grow
```

When choosing between two technically valid implementations, prefer the one that strengthens this chain.

---

## 1. Architecture principles

### 1.1 Domain before page

Pages are user journeys.

Domain concepts are the system.

Avoid implementing core business behavior exclusively inside:

```text
DashboardPage.tsx
MyCards.tsx
Contacts.tsx
```

Prefer reusable domain functions/services/components.

### 1.2 Backend authority

The browser may provide:

- validation;
- previews;
- optimistic states;
- user messaging;
- client-side entitlement hints.

The browser must not be the final authority for:

- ownership;
- protected data;
- subscription status;
- plan entitlements;
- privileged mutations;
- security-sensitive counters.

### 1.3 One canonical contract

Every important concept should have one canonical vocabulary.

The plan vocabulary of the data layer is the source of truth (`profiles.plan`):

```text
free
pro
business
```

What counts is the plan *in force*, from `active_plan_for()`: a paid plan whose
`plan_expires_at` has passed counts as `free`, and admins always count as at least `pro`.
The browser mirrors this in `effectivePlan()` (`src/lib/dataMappers.ts`).

The frontend still carries a legacy plan vocabulary (`startup`, `starter`, `growth`,
`enterprise`). `src/lib/account.ts` maps `pro` to `growth` and `business` to
`enterprise` as an interim measure (see Open items).

Provider-specific payment states (Stripe session and payment status) are translated into
the plan before they reach feature authorization.

---

## 2. Frontend architecture

### Application shell

`src/main.tsx` owns the root error boundary, the React Query provider, the router (basename from `BASE_URL`) and `AuthProvider`.

`src/App.tsx` owns:

- the public route tree;
- the authenticated route tree, each page wrapped in `Protected` (`src/components/layout/Layouts.tsx`);
- route-level code splitting: every page is `lazy()`-loaded behind a shared `Suspense` fallback.

Do not duplicate layout wrappers inside individual protected pages.

### Component layers

Use three conceptual layers:

```text
Design tokens
    ↓
UI primitives
    ↓
Domain components
```

Examples:

```text
UI primitives
  Button
  Input
  Dialog
  Badge
  Card

Domain components
  DigiConCard
  ContactRow
  RelationshipTimeline
  FollowUpCard
  NetworkMetric
```

### Page responsibility

A page should orchestrate a journey.

It should not become a catch-all repository for:

- SQL business rules;
- billing policy;
- authorization;
- design-system primitives;
- duplicated card rendering;
- domain event semantics.

---

## 3. Authentication contract

Supabase is the whole backend: Auth for identity, Postgres (with row-level security) for
data, SQL functions for rules, and Edge Functions for anything that needs a secret.

```text
Browser (React SPA)
   │  supabase-js: publishable/anon key + the user's access token
   ▼
Supabase Auth ── email + password, Google (PKCE)
   ▼
PostgREST / RPC ── every row scoped by RLS to auth.uid()
Edge Functions  ── Stripe checkout/status/webhook, Apple/Google wallet passes
```

- Sign-in, sign-up, Google, password reset and sign-out go through `supabase.auth` in
  `src/lib/auth.tsx`. New users get a `profiles` row from the `handle_new_user()`
  trigger (it also takes Google's name and photo).
- Account state (plan, role, onboarding, profile fields) is the caller's `profiles` row,
  read with `apiGet("/auth/me")` and turned into context by `toAccountState()`
  (`src/lib/account.ts`). `role = 'admin'` is shown as `super_admin`.
- Super admins come from the `digicon_super_admins` allowlist, applied only once the
  email address is confirmed (Google sign-ins arrive confirmed). Admins always have Pro.
- `GET /auth/me` has a 10 s timeout. A timeout or error sets `accountError`.
- After anything that changes the account (payment, profile save, onboarding), call
  `refreshProfile()` from `useAuth()`. `AuthProvider` is the only account state; do not
  cache `/auth/me` in React Query.
- Links that leave the router (share URLs, Stripe return URL, Supabase email and OAuth
  redirects) use `appUrl(path)`; files in `public/` use `publicAsset(path)`. Both keep
  the deploy base path (`/digicon/` on GitHub Pages). In-app links use `<Link>`.
- Tokens issued to other apps through "Sign in with DigiCon" (they carry a `client_id`
  claim) are identity-only: see `docs/oauth-provider.md`.

### Protected route contract

`Protected` (`src/components/layout/Layouts.tsx`) must:

1. wait for session and account resolution;
2. if Supabase is unreachable while signed in (`accountError`), show `AccountUnavailable`
   (Retry and Sign out), not a redirect;
3. send signed-out users to `/login?returnTo=<path+query>` (`loginPath()` in
   `src/lib/returnTo.ts`; the query string survives the Google redirect, router state
   would not). `AuthPage` reads it back through `safeReturnTo()`, which only accepts
   in-app paths;
4. send users who have not onboarded to `/onboarding`;
5. send non-admins away from admin-only routes;
6. render the authenticated shell only after access is established.

---

## 4. Public identity contract

Public cards are accessed through:

```text
/c/:slug
```

Anonymous visitors never query a table. The page calls `get_public_card(slug)`, which
returns only published cards and only their presentation fields (no `user_id`) plus
`owner_plan`, and counts the view. The connect form calls
`connect_from_public_card(slug, …)`, which validates the input and files the visitor as
an inbound connection (`source = 'public_card'`) in the owner's workspace.

QR codes (`src/lib/cardQr.ts`) and vCards (`src/lib/cardAssets.ts`) are generated in the
browser from public card data. The QR encodes `VITE_PUBLIC_APP_URL/c/:slug` (or the
current deploy when unset). Slugs never change once created, because printed QR codes
point at them.

Future enhancement:

```text
field_visibility
----------------
email: public
phone: connection_only
address: hidden
website: public
```

---

## 5. Card domain contract

A business card is both:

1. an identity representation;
2. a shareable relationship entry point.

The shared `DigiConCard` component should remain the canonical presentation layer for:

- editor preview;
- authenticated card list;
- share surfaces;
- public identity where compatible.

Do not create separate renderers that allow the editor and recipient to see different identity representations.

---

## 6. Entitlement architecture

Postgres enforces entitlements; `src/lib/entitlements.ts` only mirrors them for UX.

### Contract

```text
React
 ↓
supabase-js call (user's access token)
 ↓
RLS + active_plan_for(auth.uid())
 ↓
trigger / digicon_require_feature()
 ↓
mutation, or SQLSTATE DC402  →  ApiError 402 in the browser
```

- Free plan: at most two cards (`enforce_card_limits` trigger raises `DC402`). No edit cap.
- Paid features: `analytics`, `export`, `wallet`, `landing_pwa`, `crm_pipeline`,
  `multi_card`. `digicon_analytics()` and `digicon_card_export()` call
  `digicon_require_feature()`; the wallet Edge Functions call
  `digicon_has_capability('wallet.export')`. `landing_pwa` and `crm_pipeline` are listed
  but only the UI gates them (they show the user's own data).
- `digicon_entitlements()` returns the feature matrix.
- Plan state (`profiles.plan`, `plan_expires_at`, `role`) is pinned by
  `profiles_protect_role()`: users cannot change it. Only the service role (Stripe) and
  admins (`digicon_admin_set_plan`) move it.

### Free plan

```text
max cards = 2
analytics = paid only
export    = paid only
wallet    = paid only
```

---

## 7. Billing architecture

Stripe is the only payment provider.

```text
Pricing page (billing_plans)
   ↓
/billing  →  Edge Function stripe-checkout  { plan_id, origin_url: appUrl("") }
   ↓
Stripe Checkout (one-time card payment)
   ↓
stripe-webhook (Stripe-Signature, 5-minute window)   and/or   stripe-payment-status (polled by /payment/success)
   ↓
digicon_grant_payment()  (service role only, idempotent)
   ↓
profiles.plan + plan_expires_at; payment_transactions marked paid
```

Rules:

- The price book is the `billing_plans` table (`pro_monthly` $11, `pro_yearly` $111). The
  client sends only a plan id; amounts never come from the browser.
- Each payment buys one term: a month or a year added to `plan_expires_at`, counted from
  the later of today and the current expiry. Admin grants are open-ended. There is no
  automatic renewal.
- `origin_url` carries the SPA base path. Its scheme and host must be in
  `APP_ALLOWED_ORIGINS`; the path is kept for the success and cancel URLs. Queries,
  fragments, credentials and dot-segments are rejected (`returnBase()` in
  `supabase/functions/_shared/stripe.ts`, tested in `src/lib/stripeShared.test.ts`).
- The functions answer `503` when `STRIPE_API_KEY` or `STRIPE_WEBHOOK_SECRET` is missing.
- Do not leak Stripe terminology into feature authorization; features check the plan.

Setup: `docs/stripe-setup.md`.

---

## 8. Relationship architecture

The `relationships` table (the Relationship Workspace, shown as Connections in the UI) is the relationship model. It sits next to `interactions` (what happened, append-only) and `followups` (what should happen next). Triggers keep `last_interaction` current, open each manual connection's timeline with "Added to network", and log completed follow-ups.

The target model is:

```text
Connection
  +
Context
  +
Interactions
  +
Status
  +
Next Action
  +
Ownership
```

A relationship record already stores where and when you met, tags, interest, status, notes, health, last interaction and next action. It should keep answering:

- Who is this person?
- Where did we meet?
- When did we meet?
- Why does the connection matter?
- Who owns the relationship?
- What has happened since?
- What should happen next?

### Relationship status

The vocabulary is enforced by the `relationships_status_check` constraint:

```text
New, Connected, Qualified, Follow Up, In Progress, Active,
Partner, Customer, Prospect, Opportunity, Dormant
```

Extend it in the migration (constraint), `src/types/index.ts` and the constants together.

---

## 9. Event architecture

Long-term analytics should not depend on mutable counters alone.

Preferred model:

```text
relationship_events
```

with:

```text
id
user_id
contact_id
card_id
event_type
event_time
metadata
created_at
```

Events should be append-oriented.

Counters such as:

```text
share_count
contacts_saved
cards_shared
```

should be regarded as derived operational metrics, not the complete history of what happened.

---

## 10. Data layer

`src/lib/api.ts` keeps the `apiGet`/`apiPost`/`apiPut`/`apiPatch`/`apiDelete` functions
pages have always called, with the same paths (for example `GET /relationships?q=…`).
Each path is routed to a Supabase table or view, an RPC or an Edge Function; the routing
table is the `routes` array in that file and the full list is in README section 9.

Conventions:

- Errors surface as `ApiError` with an HTTP-style status: `DC402` → 402, `DC404` → 404,
  `42501` → 403, constraint violations → 422 with a message naming the field
  (`friendlyPgMessage()`), and a missing column/table/function → 503 "run the
  migration". Show `errorMessage(err, fallback)` to people, never a raw Postgres error.
- Column mapping between `src/types` and the schema is in `src/lib/dataMappers.ts`.
- Do not filter by `user_id` in queries: RLS scopes reads, and `user_id` defaults to
  `auth.uid()` on insert. Updates and deletes filter by `id` (PostgREST requires a filter).
- The blog (`src/lib/blogApi.ts`) uses the `blog_posts` table directly.

---

## 11. Data and authorization

Every table has RLS enabled with explicit per-operation policies, added in the same
migration as the table. A restrictive `first_party_only` policy on every table keeps
tokens from connected apps out. Security-definer functions pin `search_path` and
re-check the caller.

Every table or function should answer:

```text
Who owns this row?
Who can read it?
Who can create it?
Who can modify it?
Who can delete it?
Can anonymous users reach it (and only through which function)?
Can a connected app (client_id token) reach it? (It must not.)
```

### Testing principle

Test as the roles that really call it: anonymous, a normal user, a different user
(cross-user isolation), a paid user, an expired paid user, an admin, and a connected app.
`supabase/tests/` does this against a real PostgreSQL (`supabase/tests/run.sh`).
Never validate a policy only as the database owner.

---

## 12. Storage

There is no upload path: card photos and logos are URLs on the card. The only upload
code is in `src/pages/CardsPage.tsx`, which is not routed and writes to a Supabase
`card-photos` bucket. If uploads return, use an owner-scoped bucket policy and never let
the browser choose a storage path.

---

## 13. Data privacy

DigiCon holds professional identity and relationship information.

Therefore:

### Minimize anonymous exposure

Only explicitly public fields should be anonymously queryable.

### Preserve consent state

Contact capture should retain consent information where appropriate.

### Do not log secrets

Never log:

- service credentials;
- wallet private keys;
- payment secrets;
- auth tokens;
- unnecessary personal information.

### Export safety

Generated CSV files must defend against:

- malformed quoting;
- formula injection;
- encoding issues.

---

## 14. UX architecture

DigiCon should optimize for the moment of human connection.

### Primary UX flow

```text
Meet someone
   ↓
Share identity
   ↓
Exchange details
   ↓
Capture relationship
   ↓
Add context
   ↓
Choose next action
   ↓
Follow up
```

### Avoid premature complexity

Do not expose enterprise CRM complexity before the user has a relationship to manage.

Use progressive disclosure.

---

## 15. Accessibility contract

New functionality must preserve:

- semantic HTML;
- keyboard navigation;
- focus visibility;
- accessible names;
- live-region status messaging where needed;
- adequate contrast;
- touch target size;
- reduced-motion behavior.

Accessibility is not limited to the authenticated dashboard.

Public cards are also customer-facing product surfaces.

---

## 16. PWA and offline architecture

Current PWA behavior focuses on installation and caching.

The long-term strategic requirement is stronger:

```text
Offline identity
   ↓
Offline sharing
   ↓
Offline connection capture
   ↓
Local pending events
   ↓
Sync
   ↓
Conflict resolution
```

For networking use cases, offline relationship capture is more strategically valuable than generic offline page caching.

---

## 17. Analytics architecture

Do not optimize only for:

```text
shares
views
card count
```

The long-term KPI hierarchy should be:

```text
connections
→ qualified relationships
→ follow-ups due
→ follow-ups completed
→ opportunities
→ conversions
```

Activity metrics remain useful as diagnostic signals.

Outcome metrics should guide product decisions.

---

## 18. Error-handling strategy

User-visible errors should answer:

1. What happened?
2. Can the user recover?
3. What should they do next?

Examples:

```text
Authentication
→ sign in again

Configuration
→ configure required environment values

Payment
→ retry or contact support

Storage
→ retry / administrator action

Network
→ preserve pending work where possible
```

Avoid exposing raw infrastructure details unless useful for developers/operators.

---

## 19. Testing strategy

```bash
npx -y npm@11 ci              # npm 10 crashes on this tree; Node 24 (.nvmrc)
npm run typecheck             # tsc -b --noEmit
npm run lint                  # oxlint
npm test                      # vitest (src/**/*.test.ts[x])
npm run preflight             # aliased imports resolve; referenced public/ assets exist
npm run build                 # tsc -b && vite build
npm run check:functions       # deno check of every Edge Function (needs Deno 2)
PGHOST=localhost PGUSER=postgres PGPASSWORD=… ./supabase/tests/run.sh   # migrations + RLS
```

- **vitest** covers the data-layer routing (`api.test.ts`, with a mocked Supabase client),
  mappers and error messages, return-path safety, public asset paths, QR/vCard, Stripe
  helpers (origin allowlist, checkout parameters, webhook signatures, OAuth client
  detection), account mapping, onboarding rules, the OAuth consent copy, the admin user
  filters and the sidebar's Super Admin visibility (server-rendered).
- **`supabase/tests/run.sh`** applies every migration twice (idempotency), then runs the
  numbered assertion files through `99_report.sql`: RLS isolation, plan limits and terms,
  public capture, admin and super-admin rules, payment grants, link safety, and
  identity-only OAuth tokens.
- **CI** (`.github/workflows/verify.yml`) runs all of the above in three jobs: frontend,
  Edge Functions (Deno) and migrations.

### Route smoke test

`scripts/smoke-routes.py` (Python Playwright; falls back to `/usr/bin/google-chrome`)
opens the public routes in a real browser and fails on the root error screen or console
errors, with a second pass where Web Storage throws. Build with placeholder
`VITE_SUPABASE_*` values, run `npx vite preview --port 4173`, then
`python3 scripts/smoke-routes.py`. It is not run in CI.

### End-to-end priorities

```text
signup (email or Google)
→ create card
→ share card / QR
→ public contact capture
→ connection management
→ follow-up state change
→ paid upgrade (Stripe test card)
→ entitlement change, and expiry
```

---

## 20. Deployment contract

A deployment is not complete until:

- typecheck, lint, vitest, preflight, build, the Deno check and `supabase/tests/run.sh` pass;
- every migration is applied (`supabase db push`) **before** the SPA that needs it goes
  live; otherwise saves fail with "DigiCon's database is missing an update";
- Edge Functions are deployed (`stripe-webhook` with `--no-verify-jwt`) and their secrets
  set: `APP_ALLOWED_ORIGINS`, `STRIPE_API_KEY`, `STRIPE_WEBHOOK_SECRET`, wallet keys;
- the SPA build has `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` (or
  `VITE_SUPABASE_ANON_KEY`) and `VITE_PUBLIC_APP_URL`;
- Supabase Auth redirect URLs include every deployed origin and base path, and Google is
  enabled (`docs/google-sign-in.md`);
- the Stripe webhook points at `/functions/v1/stripe-webhook` and matches
  `STRIPE_WEBHOOK_SECRET`;
- public-card sharing works anonymously and plan limits cannot be bypassed through direct
  PostgREST calls.

Hosts: Vercel (`vercel.json`), Netlify (`netlify.toml`) and GitHub Pages
(`.github/workflows/deploy-pages.yml`, served under `/digicon/`). All build on Node 24
(`engines`, `.nvmrc`). GitHub Pages must be set to **Source: GitHub Actions** in the
repository settings; a branch source publishes the raw repository instead of the build.
Designate one canonical production host to prevent configuration drift.

---

## 21. Change management

Changes fall into four categories.

### UI-only

Examples:

- copy;
- spacing;
- visual hierarchy.

Usually low architectural risk.

### Domain behavior

Examples:

- card limits;
- relationship state;
- billing rules.

Require domain-contract review.

### Data/security

Examples:

- collection shapes and indexes;
- authorization rules;
- admin routes;
- storage policies.

Require API tests.

### External integrations

Examples:

- Stripe;
- Supabase Auth;
- wallets;
- analytics vendors.

Require:

- environment review;
- CSP and CORS review;
- webhook review;
- failure-path testing.

---

## 22. Architectural decision records

Significant decisions should live under:

```text
docs/adr/
```

Recommended baseline:

```text
ADR-001-auth-identity.md
ADR-002-billing-provider-abstraction.md
ADR-003-entitlement-boundary.md
ADR-004-relationship-model.md
ADR-005-public-identity-privacy.md
ADR-006-event-and-analytics-model.md
ADR-007-offline-connection-capture.md
```

An ADR should describe:

```text
Context
Decision
Alternatives
Consequences
Migration/implementation notes
```

---

## 23. Developer checklist

Before coding:

```text
What user/business outcome changes?
What domain concept changes?
Does data change?
Does authorization change?
Does entitlement change?
Does the public/private boundary change?
Does analytics need a new event?
```

Before merging:

```text
npm run typecheck, npm run lint, npm test, npm run preflight, npm run build
npm run check:functions, ./supabase/tests/run.sh (for supabase/ changes)
review security implications
review documentation implications
```

The goal is not simply shipping code.

The goal is preserving a coherent system.

---

## 24. Environment variables

`.env.example` lists the frontend variables.

### Frontend (build time)

| Variable | Required | Purpose |
|---|---:|---|
| `VITE_SUPABASE_URL` | Yes | Supabase project URL |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | One of these | Publishable key (`sb_publishable_…`), preferred |
| `VITE_SUPABASE_ANON_KEY` | One of these | Legacy anon key, used when no publishable key is set |
| `VITE_PUBLIC_APP_URL` | No | Canonical origin (+ base path) encoded in QR codes and wallet passes |
| `VITE_STRIPE_TEST_MODE` | No | `true` shows the Stripe test-card hint outside development |
| `VITE_STRIPE_PUBLISHABLE_KEY` | No | Read only by the deprecated `StripeCheckoutButton` |

### Edge Function secrets (`supabase secrets set`)

| Secret | Used by | Purpose |
|---|---|---|
| `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` | all | Provided automatically on hosted projects |
| `APP_ALLOWED_ORIGINS` | Stripe functions, CORS | Comma-separated SPA origins |
| `STRIPE_API_KEY` | `stripe-checkout`, `stripe-payment-status` | Stripe secret key |
| `STRIPE_WEBHOOK_SECRET` | `stripe-webhook` | Webhook signing secret |
| `WALLET_ALLOWED_ORIGINS`, Apple/Google wallet keys | wallet functions | See each function's header comment |

### Local Supabase only

`SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID` and `SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET`
feed `[auth.external.google]` in `supabase/config.toml`. Never prefix them with `VITE_`.

---

## 25. Open items

Known gaps, stated as facts about the code.

- Seven page files are not routed: `CardsPage`, `ContactsPage`, `SettingsPage`,
  `AnalyticsPage`, `EcoPage`, `Home`, `Dashboard` (kept by decision). Several use the
  older `contacts`/`eco_stats` tables and the `create_business_card`/
  `update_business_card` RPCs; `Home` asks for `/status`, which no longer exists.
- Deprecated and unused by the app: `src/components/StripeCheckoutButton.tsx` (invokes a
  `stripe-create-checkout-session` function that does not exist, and drops the base path
  from its return URL), `src/config/stripePlans.ts`, `src/lib/cardMutations.ts`, and the
  `subscriptions` table with the `startup/starter/growth/enterprise` vocabulary.
- Interim plan mapping in the frontend: `pro` maps to `growth` and `business` to
  `enterprise` (`src/lib/account.ts`). `UpgradeRequiredDialog` and `suggestedPlan` still
  name legacy tiers.
- Paid terms do not renew automatically (one-off Checkout payments, not Stripe
  subscriptions), and there is no reminder before a term ends.
- `landing_pwa` and `crm_pipeline` are listed as paid features but only the UI gates them.
- `connect_from_public_card()` has no rate limit or bot check, and the connect form has no
  consent checkbox (Philippine Data Privacy Act).
- "Sign in with DigiCon" works only after the OAuth Server is enabled in the dashboard
  with the path `/oauth/consent` (`docs/oauth-provider.md`).
- Demo accounts seeded by the old FastAPI `seed.py` used a hard-coded password that is
  still in git history. If any real account ever used it, change that password.
- Language preference is stored per browser (`localStorage`), not per account.
- The scope of the Eco feature is undecided.
- Stale-tab chunk errors after a deploy show the error screen with Reload; there is no
  automatic self-heal yet.
- Two accessibility settings systems: the visible `src/a11y/AccessibilityBar.tsx` and
  `src/lib/a11y.tsx` (`useA11y`). Its panel `AccessibilityTools` is not rendered, so the
  bar's Reduce motion never reaches AuthPage's `calm`; `src/a11y/a11y.ts` is an unused
  third provider.

---

## 26. North-star engineering test

Before adding a feature, ask:

> **Does this make DigiCon better at turning networking activity into relationship capital?**

If the answer is no, the feature should justify itself on another strong architectural or commercial basis.

If the answer is yes, it should strengthen one or more of:

```text
Identity
Share
Connect
Capture
Organize
Follow up
Measure
Grow
```
