# DigiCon — Digital Connections

> **Your digital identity. Your connections. Your network.**

DigiCon turns the business card from a static identity page into a practical relationship-management tool for professionals, startups, SMEs, and growing organizations.

DigiCon is built around one outcome:

> **Never lose a valuable connection again.**

The product journey is intentionally broader than a digital-card generator:

```text
Identity → Share → Connect → Capture → Organize → Follow up → Measure → Grow
```

The application implements the first layers of that journey through digital cards, public identities, connection capture, a Relationship Workspace (connections, interactions, follow-ups), analytics, plan-based entitlements, wallet/PWA support, accessibility, and a FastAPI + MongoDB backend. Supabase provides sign-in only.
## 1. Product thesis

A digital business card is the entry point, not the destination.

DigiCon is designed for people who meet people whose relationships matter: SME owners, founders, consultants, freelancers, sales and business-development professionals, recruiters, agency owners, real-estate professionals, community leaders, and other frequent networkers.

The product should help a user move from:

> “Nice meeting you.”

to:

> **“This person is now a structured, actionable relationship in my network.”**

That principle should guide new features, schema changes, UX decisions, analytics, and monetization.

## 2. What DigiCon is — and is not

### DigiCon is

- A professional digital identity layer.
- A fast sharing and connection layer.
- A lightweight Relationship Workspace for connections, interactions and follow-ups.
- A place to capture and organize relationships.
- An analytics surface for networking activity and outcomes.
- A foundation for follow-up, relationship intelligence, and network growth.

### DigiCon is not

- Merely a prettier QR business card.
- A full enterprise CRM replacement.
- A collection of disconnected templates and vanity metrics.

The strategic category is the **missing middle between the digital business card and heavyweight CRM**.

## 3. Current product capabilities

| Capability | Current state |
|---|---|
| Digital identity | Branded cards, profile data, photos, QR/share URLs |
| Sharing | Public card links at `/c/:slug`, QR code and vCard served by the API |
| Connection capture | Public-card connect form creates a connection in the card owner's workspace |
| Relationship Workspace | Connections, status, notes, interactions, follow-ups, pipeline view (`/contacts`, `/followups`, `/crm`) |
| Networking analytics | Dashboard summary and analytics endpoints (analytics is a paid feature) |
| Entitlements | Free plan limited to two cards; paid-plan checks enforced by the API |
| Billing | Stripe Checkout one-time payment via the API; Pricing page lists the backend plans |
| Wallet | vCard and QR from the API; Apple/Google Wallet pass signing is not implemented in the API (see Open items) |
| PWA | Install prompt handling, iOS guidance, service-worker registration |
| Accessibility | Accessibility provider, skip link, user-facing accessibility tools |
| Localization | English and Filipino/Tagalog support infrastructure (preference stored per browser) |
| Content | Blog and resources pages, admin blog editor |
| Quality controls | Frontend typecheck, lint, build and vitest; backend pytest suite |

Some capabilities described in product or architecture documentation are still evolving. Treat the code in `src/` and `backend/`, and the deployment configuration, as the executable source of truth. Known gaps are listed in [Open items](#open-items).

## 4. Architecture at a glance

```text
                          DIGICON
                   Digital Connections

      ┌───────────────────────┼───────────────────────┐
      │                       │                       │
   Identity                Connection             Relationship
      │                       │                       │
   Cards/Profile         QR / Link / Share       Contacts
   Public Identity       Contact Capture         Notes/Status
   Wallet/PWA             Consent                 Follow-up
      │                       │                       │
      └───────────────────────┼───────────────────────┘
                              │
                       Relationship Data
                              │
                 ┌────────────┼────────────┐
                 │            │            │
              Insights    Automation    Analytics
                 │            │            │
             Network       Reminders       ROI
              quality       Tasks        Conversion
                 │            │            │
                 └────────────┼────────────┘
                              │
                             Growth
```

### Frontend

```text
index.html
  ↓
src/main.tsx            (BrowserRouter basename from BASE_URL)
  ↓
src/App.tsx
  ├── Public routes
  └── Protected routes (auth + account + onboarding guard)
```

Every page in `src/App.tsx` is route-level lazy loaded, so public-card and first-visit paths do not pay for authenticated chunks until needed. Account state (plan, `isPaid`, `isAdmin`, `onboarded`) comes from `GET /api/auth/me` through `src/lib/auth.tsx` and `src/lib/account.ts`. If the API is unreachable while the user is signed in, `Protected` shows a retry screen (`accountError`) instead of treating the user as signed out.

### Backend and data ownership

```text
Browser (React SPA)
   │  Supabase sign-in            ┌──────────────┐
   ├────────────────────────────▶ │ Supabase Auth│  (authentication only)
   │  Authorization: Bearer <access token>        └──────┬───────┘
   ▼                                                      │ token validated
FastAPI (backend/)  ◀─────────────────────────────────────┘
   │
   ▼
MongoDB: users, cards, relationships, interactions,
         followups, payment_transactions, blog_posts
```

FastAPI + MongoDB (`backend/`) owns users, plan, role, onboarding, cards, relationships, interactions, follow-ups and payments. Supabase is used for authentication only: the SPA sends the Supabase access token as `Authorization: Bearer` to the API, and `backend/lib/auth.py` validates it against Supabase and mirrors the user in MongoDB (created on first request with plan `free`).

Exceptions to know about:

- The blog and the admin blog editor in the SPA (`src/lib/blogApi.ts`) still read and write the Supabase `blog_posts` table directly; the backend also exposes `/api/posts`.
- `src/lib/wallet.ts` and `src/pages/WalletExport.tsx` still call Supabase Edge Functions and RPCs (see Open items).
- The backend keeps cookie-session `/api/auth/signup` and `/api/auth/login` endpoints for local development only. Outside `APP_ENV=development` they return `404` and the legacy `digicon_session` cookie is ignored. The SPA does not use them.

### Architectural boundary

The browser is responsible for presentation, interaction, optimistic UX, and public-safe calls.

The backend API is authoritative for:

- identity ownership (every query is scoped to the authenticated user);
- authorization and role checks;
- plan state and entitlement enforcement (`402` for paid features and the free card limit);
- the payment price book and Stripe webhook state;
- mutation integrity.

Client-side entitlement checks exist to guide UX; they are not a security boundary.

## 5. Repository structure

```text
digicon/
├── .github/workflows/        verify.yml (CI), deploy-pages.yml (GitHub Pages)
├── backend/                  FastAPI + MongoDB API
│   ├── lib/                  auth.py, settings.py, db.py, dates.py, insights_rules.py
│   ├── models/
│   ├── routers/              auth, cards, content, followups, insights, payments, relationships
│   ├── tests/                in-process pytest suite (mongomock)
│   ├── test/                 older live-server pytest suite
│   ├── server.py             app entry point (routes under /api)
│   ├── seed.py               demo data (needs SEED_PASSWORD)
│   ├── seed_blog_posts.py, blog_seed.json, BLOG_PUBLISHING.md
│   ├── requirements.txt, requirements-dev.txt, pytest.ini
├── docs/
│   ├── DEVELOPER.md
│   └── superpowers/plans/    implementation plans
├── memory/SPEC.md            living product/stack spec
├── public/                   static assets, manifest.json, sw.js
├── scripts/                  preflight.mjs, check-repo-complete.sh
├── src/
│   ├── a11y/                 accessibility bar, tools, cookie consent
│   ├── components/           admin, blog, brand, card, contacts, dashboard, kit, layout, ui
│   ├── config/               paypalPlans.ts, stripePlans.ts (deprecated catalogue, see Open items)
│   ├── content/              landing.ts, support.ts
│   ├── hooks/
│   ├── lib/                  api.ts, auth.tsx, account.ts, pricing.ts, entitlements.ts, supabase.ts, ...
│   ├── pages/
│   ├── pwa/
│   ├── types/
│   ├── App.tsx, main.tsx, index.css
├── supabase/                 migrations, edge functions, SQL tests (legacy; see Open items)
├── tools/                    gen_banners.py, gen_brand.py
├── netlify.toml, vercel.json
├── package.json, vite.config.ts, tsconfig*.json
└── README.md
```

### Where to put new code

- **Page-level user journeys:** `src/pages/`
- **Reusable UI primitives:** `src/components/ui/`
- **DigiCon-specific domain components:** `src/components/card/`, or another domain folder under `src/components/`
- **Cross-cutting application services:** `src/lib/`
- **Product copy/content:** `src/content/`
- **API endpoints and business rules:** `backend/routers/` and `backend/lib/`
- **API tests:** `backend/tests/`
- **Frontend unit tests:** next to the code as `*.test.ts` (vitest)
- **Build/deployment checks:** `scripts/` and `.github/workflows/`

Avoid putting business rules directly inside large page components when a rule can be expressed as a reusable domain contract or enforced by the API.

## 6. Routes

Defined in `src/App.tsx`; the router basename comes from `BASE_URL` (GitHub Pages serves the app under `/digicon/`).

| Route | Access | Purpose |
|---|---|---|
| `/` | Public | Landing experience |
| `/login`, `/signup` | Public | Sign in and sign up (Supabase Auth) |
| `/pricing` | Public | Plans from the API; paid calls to action go to `/billing` |
| `/c/:slug` | Public | Public DigiCon identity and connect form |
| `/support`, `/blog`, `/blog/:slug`, `/resources/five-minute-networking-tracker` | Public | Support and content |
| `/about`, `/faq`, `/use-cases`, `/resources`, `/terms`, `/privacy`, `/cookies`, `/accessibility` | Public | Information pages |
| `/onboarding` | Authenticated | First-run setup |
| `/dashboard` | Authenticated | Networking overview |
| `/cards`, `/cards/new`, `/cards/:cardId` | Authenticated | List, create and edit cards |
| `/share` | Authenticated | Share surfaces |
| `/contacts`, `/contacts/:relId` | Authenticated | Connections (Relationship Workspace) |
| `/followups`, `/crm` | Authenticated | Follow-ups and pipeline view |
| `/analytics` | Authenticated | Networking analytics |
| `/wallet`, `/landing-pwa` | Authenticated | Wallet export and landing PWA |
| `/settings` | Authenticated | Account settings |
| `/billing`, `/checkout`, `/payment/success`, `/payment/cancel` | Authenticated | Stripe Checkout flow |
| `/admin` | Admin | Admin panels and blog editor |
| `/tools` | Admin | Internal tools |

Protected pages are wrapped by `Protected` (`src/components/layout/Layouts.tsx`). It waits for session and account state, redirects signed-out users, sends users who have not onboarded to `/onboarding`, restricts admin pages, and shows a retry screen when the account cannot be loaded.

Unknown routes render the landing page.

## 7. Core domain model

Stored in MongoDB collections owned by the API: `users`, `cards`, `relationships`, `interactions`, `followups`, `payment_transactions`, `blog_posts`.

### Identity

A `cards` document represents a professional identity that can be rendered publicly and shared through a stable slug URL (`/c/:slug`).

### Connection (relationship)

A `relationships` document represents a person captured into the user's workspace: identity details, where and when you met, status, notes, tags, interest, health score, last interaction, and next action. Manually added connections have source `manual`; public-card captures arrive through `POST /api/public/cards/{slug}/connect`.

### Interactions and follow-ups

`interactions` record what happened with a connection (append-only from the API). `followups` hold dated tasks that can be completed. The Relationship Workspace pages read and write these through the API.

### Future event model

The system does not yet model every action (shares, views, status changes) as a first-class append-only event. The preferred future model is:

```text
relationship_events
-------------------
id
user_id
contact_id
card_id
event_type
event_time
metadata
created_at
```

Candidate event types:

```text
card_shared
card_viewed
contact_captured
contact_saved
note_added
status_changed
followup_created
followup_completed
meeting_recorded
email_clicked
phone_clicked
website_clicked
```

This event layer should become the foundation for analytics, reminders, auditability, and relationship intelligence.

## 8. Entitlements and monetization

Plan state lives in the API (`users.plan`: `free`, `pro`, `business`). The API enforces it in `backend/lib/auth.py`:

- free plan: up to two cards (`FREE_LIMITS`); `POST /api/cards` returns `402` beyond that;
- paid features (`PAID_FEATURES`): `analytics`, `export`, `wallet`, `landing_pwa`, `crm_pipeline`, `multi_card`. Today only `analytics` (`GET /api/analytics`) and `export` (`GET /api/cards/{id}/export`) are gated by `require_feature`; the others are listed but not gated (see Open items);
- `GET /api/entitlements` reports the feature matrix.

`src/lib/entitlements.ts` is a UX helper that mirrors these rules in the browser. The architectural rule is:

> **The client can explain a capability; the server must enforce it.**

### Payments

Payments use the official `stripe` SDK in `backend/routers/payments.py`:

- the server holds the price book (`PLANS`: `pro_monthly` at $11, `pro_yearly` at $111); the client sends only a plan id;
- `POST /api/payments/checkout` creates a one-time Stripe Checkout card payment (`payment_method_types=["card"]`). `origin_url` is the SPA URL including its base path (e.g. `https://example.github.io/digicon`); its scheme and host must be in `FRONTEND_ORIGINS`, and the path is kept for the success and cancel URLs;
- `GET /api/payments/status/{session_id}` reports payment state;
- `POST /api/webhook/stripe` is verified with `STRIPE_WEBHOOK_SECRET` and grants the plan on a paid `checkout.session.completed` or `checkout.session.async_payment_succeeded`;
- `GET /api/payments/plans` feeds the Pricing page, which sends paid calls to action to `/billing`.

A successful payment sets the plan permanently: there is no subscription renewal or expiry. PayPal is not supported by the API.

### Plan vocabulary

The API uses `free | pro | business`. The frontend plan ids (`startup | starter | growth | enterprise`) are legacy; `src/lib/account.ts` maps `pro` to `growth` and `business` to `enterprise` as an interim measure.

## 9. API and backend contracts

The API is a FastAPI app (`backend/server.py`) with every route under `/api`. Interactive docs are served by FastAPI at `/docs` when the backend runs. Routers:

| Router | Routes |
|---|---|
| `auth` | `GET /auth/me`, `POST /auth/onboarding`, `PATCH /auth/profile`; legacy `POST /auth/signup`, `/auth/login` (development only, `404` elsewhere), `/auth/logout` |
| `cards` | `GET/POST /cards`, `PUT/DELETE /cards/{id}`, `GET /cards/{id}/export`; public: `GET /public/cards/{slug}`, `/qr.png` (encodes `PUBLIC_APP_URL`), `/vcard` (published cards only) and `POST /public/cards/{slug}/connect` |
| `relationships` | `/relationships` CRUD, `/relationships/{id}/interactions` |
| `followups` | `/followups` list, create, patch, delete |
| `insights` | `GET /dashboard`, `GET /analytics` |
| `content` | `GET /posts`, `GET /posts/{slug}`, `GET /entitlements`, admin routes under `/admin` |
| `payments` | `GET /payments/plans`, `POST /payments/checkout`, `GET /payments/status/{id}`, `POST /webhook/stripe` |

Authenticated routes accept `Authorization: Bearer <Supabase access token>`. See `backend/routers/` for exact request and response models.

### API design rule

When a capability changes system state, prefer:

```text
UI
 ↓
Domain contract
 ↓
API endpoint (authoritative checks)
 ↓
Database mutation
```

Security-sensitive business logic must not live only inside React components.

### Public versus authenticated data

Public card reads use the constrained `PublicCard` response model. Authenticated queries are scoped to the signed-in user's id.

## 10. Security model

DigiCon treats security as a system property.

### Browser environment

Only `VITE_*` variables are exposed to the browser bundle.

Never expose:

- Stripe secret or webhook keys;
- `JWT_SECRET`, database URLs or other server-only credentials;
- wallet signing keys.

### Authentication

Supabase Auth is the identity provider. The API validates each bearer token against Supabase (`/auth/v1/user`) and never trusts it locally.

Supabase also sends every auth email (sign-up confirmation, password reset). Production needs custom SMTP and the right redirect URLs in the Supabase dashboard, or most new users never get a confirmation email: see [docs/auth-email.md](docs/auth-email.md).

### Production configuration

The backend refuses to start in production (`APP_ENV=production`) when `JWT_SECRET` is missing or is the old public development value, when `CORS_ORIGINS` or `FRONTEND_ORIGINS` is missing or contains `*`, when `PUBLIC_APP_URL` is missing or not `https://`, or when `SUPABASE_URL` or `SUPABASE_ANON_KEY` is missing. An `APP_ENV` other than `production` or `development` also stops startup. `seed.py` refuses to run in production.

### Authorization

Every relationship, follow-up and card query is scoped to the authenticated user. Admin routes require the `super_admin` role. Paid features return `402` for free users.

### Payments

The webhook is verified with `STRIPE_WEBHOOK_SECRET`; the price book is server-side so clients cannot choose an amount.

### Public data

Anonymous users see only the public-card projection and can submit the connect form for a card.

### CSV export

CSV output must safely escape quotes and guard against spreadsheet formula injection because contact fields are user-controlled.

### HTTP security

`netlify.toml` sets baseline security headers and a CSP. Changes to third-party integrations, including a separate API origin, must be reflected in the CSP and verified in production.

## 11. Accessibility and UX principles

DigiCon optimizes for clarity, confidence, and speed at the moment of connection.

The preferred UX progression is:

```text
Create identity
   ↓
Share
   ↓
Capture connection
   ↓
Organize relationship
   ↓
Take next action
   ↓
Measure outcome
```

Advanced functionality should appear progressively rather than overwhelming the first interaction.

Every new flow should preserve:

- keyboard accessibility;
- visible focus states;
- semantic controls;
- accessible labels;
- meaningful status announcements;
- readable contrast;
- mobile touch targets;
- clear error recovery;
- reduced-motion accommodation where relevant.

## 12. Environment variables

The frontend variables are listed in `.env.example` (copy it to `.env`). The backend loads `backend/.env` if present.

### Frontend (build-time, `VITE_*`)

| Variable | Required | Purpose |
|---|---:|---|
| `VITE_SUPABASE_URL` | Yes | Supabase project URL (auth) |
| `VITE_SUPABASE_ANON_KEY` | Yes | Supabase public/anon key |
| `VITE_API_BASE_URL` | No | Origin of the API, no trailing `/api`. Empty means same origin (`/api`) |
| `VITE_PUBLIC_APP_URL` | No | Canonical origin for share URLs and QR codes in legacy wallet code (`src/lib/wallet.ts`, unrouted `CardsPage`) |
| `VITE_STRIPE_TEST_MODE` | No | `true` shows the Stripe test-card hint on checkout outside `npm run dev` |
| `VITE_PAYPAL_CLIENT_ID`, `VITE_PAYPAL_ENVIRONMENT`, `VITE_STRIPE_PUBLISHABLE_KEY` | No | Read only by deprecated components (see Open items) |

### Backend

| Variable | Required | Purpose |
|---|---:|---|
| `APP_ENV` | No | `production` or `development` (default `development`); anything else refuses to start |
| `MONGO_URL` | Yes | MongoDB connection string (`backend/lib/db.py`) |
| `DB_NAME` | Yes | MongoDB database name |
| `JWT_SECRET` | Production | Signs the development-only legacy session cookie. Unset in development: a random per-process secret (with a warning) |
| `CORS_ORIGINS` | Production | Comma-separated allowed origins; no `*` in production |
| `FRONTEND_ORIGINS` | No | Allowed frontend origins; falls back to `CORS_ORIGINS` without `*`, then `http://localhost:3000` in development |
| `PUBLIC_APP_URL` | Production | Where the SPA is served, origin plus base path (e.g. `https://example.github.io/digicon`); QR codes encode `{PUBLIC_APP_URL}/c/{slug}`. Development default `http://localhost:3000` |
| `SUPABASE_URL` | Production | Used to validate bearer tokens |
| `SUPABASE_ANON_KEY` | Production | Used to validate bearer tokens |
| `STRIPE_API_KEY` | For payments | Without it checkout returns 503 |
| `STRIPE_WEBHOOK_SECRET` | For payments | Verifies `POST /api/webhook/stripe` |
| `SEED_PASSWORD` | For `seed.py` | Password for seeded demo accounts; seeding is refused in production |

Full detail and validation rules: `backend/lib/settings.py`.

## 13. Local development

The tree needs Node 22+ and npm 11. npm 10 crashes on this dependency tree, so use `npx -y npm@11 ci`.

```bash
git clone https://github.com/secretariatlivable/digicon.git
cd digicon
npx -y npm@11 ci
npm run dev
```

Backend (needs MongoDB):

```bash
cd backend
pip install -r requirements.txt
# set MONGO_URL, DB_NAME, SUPABASE_URL, SUPABASE_ANON_KEY (see section 12)
uvicorn server:app --port 8001
```

Frontend commands:

```bash
npm run dev          # Vite dev server
npm run typecheck    # tsc -b --noEmit
npm run lint         # oxlint
npm test             # vitest run
npm run build        # tsc -b && vite build
npm run preview      # serve the build on http://localhost:4173
```

`npm run preview` serves the production build on port 4173; add `http://localhost:4173` to the backend `FRONTEND_ORIGINS` (and `CORS_ORIGINS`) to test checkout from it.

Backend tests:

```bash
pip install -r backend/requirements-dev.txt
cd backend && python -m pytest tests -q
```

The `tests` suite runs in process against mongomock and needs no live server. See `docs/DEVELOPER.md` for details.

## 14. Database

MongoDB collections are created on demand by the API; there are no migrations for them. Use `backend/seed.py` (with `SEED_PASSWORD` set) for demo data and `backend/seed_blog_posts.py` for blog posts.

The `supabase/` directory is legacy. It holds migrations and SQL tests from when Supabase was the data backend, plus Edge Functions that are deprecated or only used by wallet export (see Open items). The SPA still uses the Supabase `blog_posts` table (`supabase/migrations/20260903000000_blog_posts_cms.sql`). Supabase SQL tests: `PGHOST=localhost PGPORT=5432 PGUSER=postgres ./supabase/tests/run.sh` (see `supabase/tests/README.md`).

## 15. CI and quality gates

`.github/workflows/verify.yml` runs on pushes to `main` and on pull requests:

```text
frontend
  ├── npm ci
  ├── TypeScript typecheck (tsc -b --noEmit)
  ├── lint (oxlint)
  ├── vitest (npm test)
  └── Vite build

backend
  └── pytest tests (Python 3.13, in process, mongomock)

migrations
  └── PostgreSQL migration + RLS assertions (legacy Supabase SQL)
```

`scripts/preflight.mjs` detects unresolved aliased imports and missing runtime assets.

## 16. Deployment

DigiCon is two deployables: a Vite SPA and the FastAPI backend.

**SPA.** Definitions exist for Netlify (`netlify.toml`), Vercel (`vercel.json`) and GitHub Pages (`.github/workflows/deploy-pages.yml`, published on pushes to `main`, served under `/digicon/`). Designate one canonical production platform and treat the others as secondary. Pages builds read the repository variables `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` and `VITE_API_BASE_URL`.

**API.** Run `backend/server:app` with `APP_ENV=production` and the variables in section 12. With the SPA and API on the same origin, leave `VITE_API_BASE_URL` empty. With a separate API origin:

1. set `VITE_API_BASE_URL` to the API origin (no trailing `/api`) in the SPA build environment;
2. add that origin to `connect-src` and `img-src` in the `netlify.toml` CSP (QR images load from the API);
3. list the static site's origin in the backend `CORS_ORIGINS` and `FRONTEND_ORIGINS`;
4. set the backend `PUBLIC_APP_URL` to the SPA's URL including its base path, so QR codes open the SPA rather than the API host.

Before deployment, run `npm run typecheck`, `npm run lint`, `npm test`, `npm run build` and the backend tests, then confirm:

1. hosting and backend environment variables are configured;
2. Supabase Auth redirect URLs include the deployed origin and base path (sign-up and reset emails redirect to `<base>/login`);
3. the Stripe webhook points at `/api/webhook/stripe` and `STRIPE_WEBHOOK_SECRET` matches;
4. the CSP matches actual third-party integrations and the API origin;
5. `/c/:slug` works anonymously;
6. protected routes require authentication and the API returns `401` without a token;
7. plan limits cannot be bypassed through direct API calls.

## 17. Operational readiness

Production readiness means more than a successful build.

Failures should be distinguishable as:

```text
configuration failure
        ↓
authentication failure
        ↓
authorization failure (401/403)
        ↓
business-rule/entitlement failure (402)
        ↓
provider/webhook failure
        ↓
UI/network failure
```

User-facing errors should be actionable without leaking infrastructure details or secrets.

## 18. Product architecture roadmap

### P0 — Authoritative domain boundaries

- Keep card limits and paid-feature checks enforced in the API.
- Decide the billing model (renewal and expiry) beyond one-time payments.
- Keep public-card access behind a constrained projection.

### P1 — Relationship infrastructure

- Introduce `relationship_events`.
- Add relationship timeline.
- Add “how we met” context.
- Add next action/follow-up.
- Track last interaction.
- Track relationship state transitions.

### P1 — Outcome-centered analytics

Evolve from activity-only metrics toward:

```text
connections
→ qualified relationships
→ follow-ups due
→ follow-ups completed
→ opportunities
→ conversions
```

### P2 — Network intelligence

- Relationship health.
- Follow-up suggestions.
- Event mode.
- Shared relationship ownership.
- Offline-first connection capture and synchronization.

## 19. Architecture protection rules

### Rule 1 — One domain concept, one canonical vocabulary

Do not introduce provider-specific synonyms into the domain model.

### Rule 2 — Client checks are UX, not security

Anything affecting access, money, or protected data must be enforced by trusted backend logic.

### Rule 3 — Prefer events over counters for business history

Counters are derived metrics. Capture the underlying interaction whenever future analytics or auditability matter.

### Rule 4 — Keep public identity deliberately narrow

A field being present in a user's profile does not mean it should be anonymously queryable.

### Rule 5 — Avoid duplicate identity representations

The same identity should render consistently across editor preview, card list, public card, sharing surfaces, and wallet representations.

### Rule 6 — Design for recovery

Authentication, billing, uploads, connectivity, and provider failures must produce understandable recovery paths.

### Rule 7 — Document architectural decisions

Significant architectural changes should update ADRs/developer documentation instead of relying solely on implementation comments.

## 20. Contribution workflow

Before opening a pull request:

```bash
npx -y npm@11 ci
npm run typecheck && npm run lint && npm test && npm run build
cd backend && python -m pytest tests -q
```

For changes to the legacy Supabase SQL:

```bash
PGHOST=localhost PGPORT=5432 PGUSER=postgres ./supabase/tests/run.sh
```

A PR should explain:

- the user/business outcome;
- the changed domain contract;
- data/API/authorization implications;
- how behavior was tested;
- whether documentation or environment configuration changed.

Prefer small, coherent changes that preserve a green verification pipeline.

## 21. Documentation map

| Document | Purpose |
|---|---|
| `README.md` | Product, architecture, setup, quality and open items |
| `docs/DEVELOPER.md` | Developer handbook and architecture conventions |
| `memory/SPEC.md` | Living product and stack spec |
| `backend/lib/settings.py` | Authoritative backend environment settings |
| `backend/BLOG_PUBLISHING.md` | Blog publishing notes |
| `supabase/tests/README.md` | Legacy database/RLS testing methodology |
| `.github/workflows/verify.yml` | CI quality gates |

## Open items

Known gaps on this branch. Each is a fact about the code, not a plan.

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

## Final principle

DigiCon should not try to win by becoming another generic digital-business-card clone.

It should win by owning what happens **after the card is shared**:

> **Capture the connection. Understand the relationship. Remember the next step. Measure what matters. Grow the network.**
