# DigiCon Developer Handbook

> **Backend moved to Supabase (December 2026).** The FastAPI + MongoDB service and
> PayPal are gone. Sections below that mention `backend/`, `/api/...` endpoints,
> MongoDB or PayPal describe the old system and are superseded by README sections
> 4, 8, 9 and 12–16 and by
> `supabase/migrations/20261215000000_supabase_backend_cutover.sql`. Pages still call
> `apiGet("/relationships")`-style paths; `src/lib/api.ts` serves them from Supabase.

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

The API plan vocabulary is the source of truth:

```text
free
pro
business
```

The frontend still carries a legacy plan vocabulary (`startup`, `starter`, `growth`, `enterprise`). `src/lib/account.ts` maps API `pro` to `growth` and `business` to `enterprise` as an interim measure (see Open items).

Provider-specific payment states (Stripe session and payment status) are translated into the plan before they reach feature authorization.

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

Supabase Auth is DigiCon's identity provider, and nothing else. Sign-in, sign-up, password reset and sign-out go through `supabase.auth` in `src/lib/auth.tsx`.

Everything else about the account lives in the API:

```text
Supabase access token
   ↓  Authorization: Bearer
FastAPI  (backend/lib/auth.py)
   ↓  validated against Supabase /auth/v1/user
MongoDB users document (created on first request, plan "free")
```

- `src/lib/api.ts` attaches the current Supabase access token to every API call. `VITE_API_BASE_URL` selects the API origin; empty means same-origin `/api`.
- `backend/lib/auth.py` never decodes the token itself; it asks Supabase to validate it, then looks up or creates the mirrored user. Role, plan and onboarding state are read from MongoDB.
- The frontend reads plan, `isPaid`, `isAdmin` and `onboarded` from `GET /api/auth/me` (`src/lib/auth.tsx`, `src/lib/account.ts`). There is no Supabase `profiles` row to read.
- `/api/auth/signup`, `/api/auth/login` and the legacy `digicon_session` cookie work only with `APP_ENV=development` (`legacy_auth_enabled()` in `backend/lib/auth.py`); elsewhere the endpoints return `404` and the cookie is ignored. The SPA does not use them.
- `GET /auth/me` has a 10 s timeout (`apiGet(path, { timeoutMs })` in `src/lib/api.ts`; other requests have none). A timeout or error sets `accountError`.
- After anything that changes the account (payment, profile save, onboarding), call `refreshProfile()` from `useAuth()`. `AuthProvider` is the only account state; do not cache `/auth/me` in React Query.
- Links that leave the router (share URLs, Stripe return URL, Supabase email redirects) use `appUrl(path)` from `src/lib/api.ts`, which keeps the deploy base path (`/digicon/` on GitHub Pages). In-app links use `<Link>`.

### Protected route contract

`Protected` (`src/components/layout/Layouts.tsx`) must:

1. wait for session and account resolution;
2. if the API is unreachable while signed in (`accountError`), show `AccountUnavailable` (`src/components/layout/AccountUnavailable.tsx`: Retry with a pending state, and Sign out), not a redirect. `AuthPage` shows the same screen when sign-in succeeds but `/auth/me` fails;
3. redirect signed-out users to `/login`, passing the intended path in router state;
4. send users who have not onboarded to `/onboarding`;
5. send non-admins away from admin-only routes;
6. render the authenticated shell only after access is established.

---

## 4. Public identity contract

Public cards are accessed through:

```text
/c/:slug
```

The SPA fetches `GET /api/public/cards/{slug}`. The API returns only published cards, using the `PublicCard` model in `backend/routers/cards.py`: the card's presentation fields (name, title, company, bio, contact details, links, services, socials, colors, orientation, avatar and logo) plus `owner_plan`. Ownership and operational fields (such as `user_id`) are not part of the response model and must stay private. Each fetch increments the card's view counter.

Related public endpoints: `GET /api/public/cards/{slug}/qr.png`, `GET /api/public/cards/{slug}/vcard` and `POST /api/public/cards/{slug}/connect` (the connect form).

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

The API enforces entitlements; `src/lib/entitlements.ts` only mirrors them for UX and is not sufficient authorization.

### Contract

```text
React
 ↓
API request (Bearer token)
 ↓
current_user  →  users.plan
 ↓
require_feature / FREE_LIMITS  (backend/lib/auth.py)
 ↓
mutation, or 402
```

- `FREE_LIMITS = {"cards": 2}`: `POST /api/cards` returns `402` for a free user at the limit.
- `PAID_FEATURES`: `analytics`, `export`, `wallet`, `landing_pwa`, `crm_pipeline`, `multi_card`. `require_feature` is currently called for `analytics` (`GET /api/analytics`) and `export` (`GET /api/cards/{id}/export`). The others are listed but nothing gates them.
- `GET /api/entitlements` returns the feature matrix for the signed-in user.

### Free plan

```text
max cards = 2
analytics = paid only
export    = paid only
```

Paid plans (`pro`, `business`) bypass these limits. A plan is granted by a verified Stripe payment (section 7) or by an admin (`PATCH /api/admin/users/{id}/plan`).

---

## 7. Billing architecture

Stripe is the only supported payment provider. PayPal is not supported by the API.

```text
Pricing page (GET /api/payments/plans)
   ↓
/billing  →  POST /api/payments/checkout  { plan_id, origin_url: appUrl("") }
   ↓
Stripe Checkout (one-time payment)
   ↓
POST /api/webhook/stripe   (verified with STRIPE_WEBHOOK_SECRET;
                            checkout.session.completed or .async_payment_succeeded, payment_status "paid")
   ↓
users.plan updated, payment_transactions recorded
```

Rules:

- The price book is `PLANS` in `backend/routers/payments.py` (`pro_monthly` $11, `pro_yearly` $111). The client sends only a plan id; amounts never come from the browser.
- The backend uses the official `stripe` SDK. `STRIPE_API_KEY` missing returns `503` from checkout.
- Checkout is a one-time card payment (`payment_method_types=["card"]`). A successful payment grants the plan permanently; there is no renewal or expiry.
- `origin_url` carries the SPA base path. Only its scheme and host are checked against `FRONTEND_ORIGINS`; the normalized path is kept for the success and cancel URLs. Queries, fragments and dot-segments are rejected.
- The checkout screen lists `PAID_FEATURES` from `src/lib/pricing.ts` (shared with the Pricing page) and prices via `formatPlanPrice`; it shows no price until `/payments/plans` loads. The test-card hint shows only in development or with `VITE_STRIPE_TEST_MODE=true`.
- `payment_transactions.session_id` has no unique index.
- Do not leak Stripe terminology into feature authorization; features check `users.plan`.

The Supabase Stripe and PayPal flows (`supabase/functions/paypal-*`, `src/components/StripeCheckoutButton.tsx`, `PayPalSubscriptionButton.tsx`, `DigiConPayPalProvider.tsx`) are deprecated (see Open items).

---

## 8. Relationship architecture

The `relationships` collection (the Relationship Workspace, shown as Connections in the UI) is the relationship model. It sits next to `interactions` (what happened) and `followups` (what should happen next).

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

A baseline lifecycle can be:

```text
new
follow_up
active
converted
dormant
archived
```

The API's default status is `New` (`backend/routers/relationships.py`). The exact vocabulary should remain centralized.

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

## 10. API architecture

The backend is one FastAPI app (`backend/server.py`) with every route under `/api`. FastAPI serves interactive docs at `/docs` when it runs.

| Router | Responsibility |
|---|---|
| `routers/auth.py` | `/auth/me`, `/auth/onboarding`, `/auth/profile`; legacy `/auth/signup`, `/auth/login` (development only), `/auth/logout` |
| `routers/cards.py` | cards CRUD, export, and the public routes under `/public` |
| `routers/relationships.py` | relationships and their interactions |
| `routers/followups.py` | follow-ups |
| `routers/insights.py` | `/dashboard` and `/analytics` |
| `routers/content.py` | blog posts, `/entitlements`, `/admin/*` |
| `routers/payments.py` | `/payments/*` and `/webhook/stripe` |

Conventions:

- Authenticated routes depend on `current_user` (or `current_admin`) from `backend/lib/auth.py` and scope every query by `user["id"]`.
- Paid features call `require_feature`, which raises `402`.
- Dates go through `backend/lib/dates.py`; insight rules live in `backend/lib/insights_rules.py`.
- Request and response models are Pydantic classes in the router files. Treat them as the contract.

The SPA's HTTP client is `src/lib/api.ts`. The one exception to "the SPA talks only to the API" is the blog (`src/lib/blogApi.ts`), which still reads and writes the Supabase `blog_posts` table, plus the wallet export path (see Open items).

---

## 11. Data and authorization

MongoDB (collections `users`, `cards`, `relationships`, `interactions`, `followups`, `payment_transactions`, `blog_posts`) is accessed only by the API (`backend/lib/db.py`; `MONGO_URL`, `DB_NAME`). There is no row-level security: authorization is application code.

Every protected endpoint should answer:

```text
Who owns this document?
Who can read it?
Who can create it?
Who can modify it?
Who can delete it?
Can anonymous users access it?
```

### Testing principle

Test each endpoint as the roles that really call it: anonymous, a normal user, a different user (cross-user isolation), a paid user, and an admin. `backend/tests/` does this in process.

The `supabase/` directory (SQL migrations with RLS, `supabase/tests/`) is legacy from when Supabase held app data. It still matters for the `blog_posts` table the SPA uses. Do not validate any RLS policy only as a privileged database owner.

---

## 12. Storage

The API has no file-upload endpoint; card avatars and logos are URL strings on the card.

The only upload code is in `src/pages/CardsPage.tsx`, which is not routed and writes to a Supabase `card-photos` bucket. If uploads return, put them behind the API or an owner-scoped bucket policy, and never trust the browser to choose a secure storage path.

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

### Frontend

```bash
npx -y npm@11 ci      # npm 10 crashes on this tree
npm test              # vitest run (src/**/*.test.ts)
npx tsc -b --noEmit   # typecheck (npm run typecheck)
npx oxlint            # lint (npm run lint)
npx vite build        # build; `npm run build` also runs tsc -b
```

### Backend

```bash
pip install -r backend/requirements-dev.txt
cd backend && python -m pytest tests -q
```

`backend/tests/` is the current suite. It runs in process against mongomock with no live server (payments, production configuration validation, and related API behavior).

`backend/test/` is the older suite: it hits a live server at `BACKEND_URL` (default `http://localhost:8001`) and needs the backend running. Run it with `cd backend && python -m pytest test -q` only against a running instance.

CI (`.github/workflows/verify.yml`) runs typecheck (`tsc -b --noEmit`), lint, vitest and build, the backend `tests` suite on Python 3.13, and the legacy Supabase SQL assertions. The live-server `backend/test/` suite is not run in CI.

`npm run preview` serves the production build on port 4173; add `http://localhost:4173` to the backend `FRONTEND_ORIGINS` (and `CORS_ORIGINS`) to test checkout from it.

### Route smoke test

`scripts/smoke-routes.py` (Python Playwright; falls back to `/usr/bin/google-chrome`) opens `/`, `/login`, `/signup`, `/pricing`, `/support`, `/blog`, `/about` and `/c/test-slug` in a real browser and fails on the root error screen or console errors. A second pass loads `/` and `/login` with Web Storage methods that throw and fails only on the error screen. Widgets mounted on every route must use `src/lib/storage.ts` (`readStorage`/`writeStorage`/`removeStorage`) rather than calling `localStorage` directly. Build with placeholder `VITE_SUPABASE_*` values, run `npx vite preview --port 4173`, then `python3 scripts/smoke-routes.py`. It is not run in CI.

### End-to-end priorities

Test the highest-value journeys:

```text
signup
→ create card
→ publish/share card
→ public contact capture
→ authenticated connection management
→ follow-up state change
→ paid upgrade
→ entitlement change
```

---

## 20. Deployment contract

A deployment is not complete until:

- frontend build, typecheck, lint and vitest pass;
- backend `python -m pytest tests -q` passes;
- `APP_ENV=production` and every required backend variable is set (the API refuses to start otherwise);
- the SPA build has `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` and, for a separate API origin, `VITE_API_BASE_URL`;
- the CSP allows the API origin in `connect-src` and `img-src` (`netlify.toml`), and the backend `CORS_ORIGINS` and `FRONTEND_ORIGINS` list the static site origin;
- the backend `PUBLIC_APP_URL` is the SPA URL including its base path (QR codes encode `{PUBLIC_APP_URL}/c/{slug}`);
- Supabase Auth redirect URLs include the deployed origin and base path;
- the Stripe webhook points at `/api/webhook/stripe` and matches `STRIPE_WEBHOOK_SECRET`;
- public-card sharing works anonymously;
- authenticated flows work and the API returns `401` without a token;
- plan limits are enforced by the API.

GitHub Pages (`.github/workflows/deploy-pages.yml`) reads the repository variables `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` and `VITE_API_BASE_URL`, and serves the app under `/digicon/`.

The canonical production host should be explicitly selected to prevent deployment configuration drift.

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
npm run typecheck, npm run lint, npm test, npm run build
cd backend && python -m pytest tests -q
review security implications
review documentation implications
```

The goal is not simply shipping code.

The goal is preserving a coherent system.

---

## 24. Environment variables

There is no `.env.example`. The backend loads `backend/.env` when present; real environment variables win.

### Frontend (build time)

| Variable | Required | Purpose |
|---|---:|---|
| `VITE_SUPABASE_URL` | Yes | Supabase project URL (authentication) |
| `VITE_SUPABASE_ANON_KEY` | Yes | Supabase public/anon key |
| `VITE_API_BASE_URL` | No | Origin of the API, no trailing `/api`; empty means same-origin `/api` |
| `VITE_PUBLIC_APP_URL` | No | Canonical origin for share URLs and QR codes in legacy code (`src/lib/wallet.ts`, `src/pages/CardsPage.tsx`) |
| `VITE_STRIPE_TEST_MODE` | No | `true` shows the Stripe test-card hint on checkout outside development (`src/pages/Billing.tsx`) |
| `VITE_PAYPAL_CLIENT_ID`, `VITE_PAYPAL_ENVIRONMENT`, `VITE_STRIPE_PUBLISHABLE_KEY` | No | Read only by deprecated components |

For a separate API origin, add it to both `connect-src` and `img-src` in the `netlify.toml` CSP, and list the static site origin in the backend `CORS_ORIGINS` and `FRONTEND_ORIGINS`.

### Backend

| Variable | Required | Source | Purpose |
|---|---:|---|---|
| `APP_ENV` | No | `lib/settings.py` | `production` or `development` (default). Any other value refuses to start |
| `MONGO_URL` | Yes | `lib/db.py` | MongoDB connection string |
| `DB_NAME` | Yes | `lib/db.py` | Database name |
| `JWT_SECRET` | Production | `lib/settings.py` | Signs the development-only legacy session cookie. Unset in development: random per process (`secrets.token_hex(32)`, logged as a warning). The old public value `digicon-dev-secret` is refused in production |
| `CORS_ORIGINS` | Production | `lib/settings.py` | Comma-separated origins; development default `*`, refused in production |
| `FRONTEND_ORIGINS` | No | `lib/settings.py` | Frontend origins. Falls back to `CORS_ORIGINS` minus `*`, then `http://localhost:3000` in development; required non-empty and wildcard-free in production |
| `PUBLIC_APP_URL` | Production | `lib/settings.py` | SPA origin plus base path, trailing `/` stripped (e.g. `https://example.github.io/digicon`). QR codes encode `{PUBLIC_APP_URL}/c/{slug}`. Development default `http://localhost:3000`; required and `https://` in production |
| `SUPABASE_URL` | Production | `lib/settings.py` | Validates bearer tokens |
| `SUPABASE_ANON_KEY` | Production | `lib/settings.py` | Validates bearer tokens |
| `STRIPE_API_KEY` | For payments | `routers/payments.py` | Checkout returns `503` without it |
| `STRIPE_WEBHOOK_SECRET` | For payments | `routers/payments.py` | Verifies `POST /api/webhook/stripe` |
| `SEED_PASSWORD` | For `seed.py` | `seed.py` | Password for seeded demo accounts; seeding is refused in production |

In production the API refuses to start when required values are missing, default or wildcard. `backend/lib/settings.py` is the authority for names, defaults and validation.

---

## 25. Open items

Known gaps on this branch, stated as facts about the code.

- Seven page files are not routed: `CardsPage`, `ContactsPage`, `SettingsPage`, `AnalyticsPage`, `EcoPage`, `Home`, `Dashboard` (kept by decision). `SettingsPage` and `AppLayout` still read the Supabase profile, which is now always null.
- Deprecated and not used by the app's pricing or onboarding path: `supabase/functions/paypal-*` and the Supabase Stripe flow, `src/components/StripeCheckoutButton.tsx`, `PayPalSubscriptionButton.tsx`, `DigiConPayPalProvider.tsx` and the `src/config/paypalPlans.ts` / `stripePlans.ts` tier catalogue. `StripeCheckoutButton`, `PayPalSubscriptionButton` and `DigiConPayPalProvider` are not imported anywhere in `src/`. `src/lib/cardMutations.ts` (Supabase RPCs) is also not imported anywhere. The type `DigiConPlanId` from `paypalPlans.ts` is still imported by `entitlements.ts`, `Pricing.tsx` and `UpgradeRequiredDialog.tsx`.
- PayPal is not supported by the API.
- `src/pages/WalletExport.tsx` still calls the Supabase Edge Functions `apple-wallet-pass` and `google-wallet-pass`, which check Supabase state, not the API plan. The API `export_card` returns a vCard link and QR only, with no signed wallet pass, and `walletUpgradeMessage` copy still promises Apple Wallet.
- Interim plan mapping in the frontend: API `pro` maps to `growth` and `business` to `enterprise` (`src/lib/account.ts`). `UpgradeRequiredDialog` and `suggestedPlan` still name legacy tiers.
- A one-time Stripe payment grants the plan permanently; there is no renewal or expiry.
- `landing_pwa` and `crm_pipeline` are listed as paid features but nothing in the backend gates them.
- There is no unique index on `payment_transactions.session_id`.
- Seeded demo accounts: rotate any password previously used (the old hard-coded one) and set `SEED_PASSWORD`.
- Language preference is stored per browser (`localStorage`), not per account.
- The scope of the Eco feature and a consent checkbox on public-card contact capture (Philippine Data Privacy Act) are undecided product items.
- Stale-tab chunk errors after a deploy show the error screen with Reload; there is no automatic self-heal yet.
- The blog UI still reads and writes the Supabase `blog_posts` table directly rather than the API `/api/posts` routes.
- Two accessibility settings systems: the visible `src/a11y/AccessibilityBar.tsx` (key `digicon-accessibility-preferences`, `data-accessibility-*` attributes) and `src/lib/a11y.tsx` (`useA11y`, key `digicon.a11y.v1`, `a11y-*` classes with no CSS). Its panel `AccessibilityTools` is not rendered, so the bar's Reduce motion never reaches AuthPage's `calm`; `src/a11y/a11y.ts` is an unused third provider.
- The unused `StripeCheckoutButton.tsx` and `PayPalSubscriptionButton.tsx` build return URLs from `window.location.origin`, dropping the deploy base path (`/digicon/`).
- Cross-origin QR download: with a separate API origin, the `download` attribute on the "Download QR image" link (`src/pages/WalletExport.tsx`) is ignored by browsers, so the PNG opens in a new tab instead of downloading.
- `scripts/check-repo-complete.sh` lists `docs/stripe-setup.md`, which does not exist in the repository.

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
