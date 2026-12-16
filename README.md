# DigiCon — Digital Connections

> **Your digital identity. Your connections. Your network.**

DigiCon turns the business card from a static identity page into a practical relationship-management tool for professionals, startups, SMEs, and growing organizations.

DigiCon is built around one outcome:

> **Never lose a valuable connection again.**

The product journey is intentionally broader than a digital-card generator:

```text
Identity → Share → Connect → Capture → Organize → Follow up → Measure → Grow
```

The application implements the first layers of that journey through digital cards, public identities, connection capture, a Relationship Workspace (connections, interactions, follow-ups), analytics, plan-based entitlements, wallet/PWA support and accessibility, on a Supabase backend: Auth (email and Google), Postgres with row-level security, SQL functions and Edge Functions.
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
| Sharing | Public card links at `/c/:slug`; QR code (`src/lib/cardQr.ts`) and vCard (`src/lib/cardAssets.ts`) generated in the browser |
| Connection capture | Public-card connect form creates a connection in the card owner's workspace |
| Relationship Workspace | Connections, status, notes, interactions, follow-ups, pipeline view (`/contacts`, `/followups`, `/crm`) |
| Networking analytics | `digicon_dashboard()` and `digicon_analytics()` SQL functions (analytics is a paid feature) |
| Entitlements | Free plan limited to two cards; paid-plan checks enforced in Postgres |
| Billing | Stripe Checkout one-time payment via Edge Functions; Pricing page lists `public.billing_plans` |
| Wallet | vCard and QR in the browser; Apple/Google Wallet passes from the `apple-wallet-pass` / `google-wallet-pass` Edge Functions |
| PWA | Install prompt handling, iOS guidance, service-worker registration |
| Accessibility | Accessibility provider, skip link, user-facing accessibility tools |
| Localization | English and Filipino/Tagalog support infrastructure (preference stored per browser) |
| Content | Blog and resources pages, admin blog editor |
| Sign-in | Supabase Auth: email + password and Continue with Google ([docs/google-sign-in.md](docs/google-sign-in.md)) |
| Profile | Name, role, company, phone, photo, networking goal, website and up to 10 social links (Settings); http/https links only, enforced by the database |
| Quality controls | Frontend typecheck, lint, build and vitest; PostgreSQL migration and RLS assertions |

Some capabilities described in product or architecture documentation are still evolving. Treat the code in `src/` and `supabase/`, and the deployment configuration, as the executable source of truth. Known gaps are listed in [Open items](#open-items).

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

Every page in `src/App.tsx` is route-level lazy loaded, so public-card and first-visit paths do not pay for authenticated chunks until needed. Account state (plan, `isPaid`, `isAdmin`, `onboarded`) comes from the caller's `profiles` row (`apiGet("/auth/me")`) through `src/lib/auth.tsx` and `src/lib/account.ts`. If Supabase is unreachable while the user is signed in, `Protected` shows a retry screen (`accountError`) instead of treating the user as signed out.

### Backend and data ownership

```text
Browser (React SPA)
   │  supabase-js (anon key + the user's access token)
   ▼
Supabase
   ├── Auth            email + password, Google (PKCE)
   ├── PostgREST       tables and views, every row scoped by RLS
   ├── SQL functions   onboarding, public card + capture, dashboard, analytics, admin
   └── Edge Functions  stripe-checkout, stripe-payment-status, stripe-webhook,
                       apple-wallet-pass, google-wallet-pass
```

Supabase is the whole backend. Pages call `apiGet`/`apiPost`/`apiPut`/`apiPatch`/`apiDelete` in `src/lib/api.ts` with the same paths they used against the former FastAPI service (for example `GET /relationships?q=…`). `api.ts` routes each path to a table or view, an RPC or an Edge Function, and maps database errors to HTTP-style statuses on `ApiError` (`DC402` → 402, `DC404` → 404, `42501` → 403). Column mapping between the API shapes in `src/types` and the schema lives in `src/lib/dataMappers.ts`.

The server-side rules are in `supabase/migrations/20261215000000_supabase_backend_cutover.sql`. The blog and its admin editor (`src/lib/blogApi.ts`) use the `blog_posts` table directly.

### Architectural boundary

The browser is responsible for presentation, interaction, optimistic UX, and public-safe calls.

Postgres and the Edge Functions are authoritative for:

- identity ownership (RLS scopes every row to `auth.uid()`);
- authorization and role checks (`digicon_is_admin()`; admin functions re-check it);
- plan state (`profiles.plan`, writable only by the service role and admins) and entitlement enforcement (`DC402` for paid features and the free card limit);
- the payment price book (`billing_plans`) and Stripe webhook state (`payment_transactions`);
- mutation integrity (triggers own slugs, counters, `source`, `last_interaction`).

Client-side entitlement checks exist to guide UX; they are not a security boundary.

## 5. Repository structure

```text
digicon/
├── .github/workflows/        verify.yml (CI), deploy-pages.yml (GitHub Pages)
├── docs/
│   ├── DEVELOPER.md          developer handbook
│   ├── stripe-setup.md, google-sign-in.md, oauth-provider.md, auth-email.md
│   └── archive/              historical plans and specs (not current)
├── public/                   static assets (brand/, media/banners/, media/hero-loop.*), manifest.json, sw.js
├── scripts/                  preflight.mjs (imports and referenced assets), smoke-routes.py (browser smoke test)
├── src/
│   ├── a11y/                 accessibility bar, tools, cookie consent
│   ├── components/           admin, blog, brand, card, contacts, dashboard, kit, layout, ui
│   ├── config/               plans.ts (frontend tier ids), stripePlans.ts (deprecated catalogue, see Open items)
│   ├── content/              landing.ts, support.ts
│   ├── hooks/
│   ├── lib/                  api.ts (data layer), dataMappers.ts, cardAssets.ts, cardQr.ts, returnTo.ts, publicAsset.ts, auth.tsx, account.ts, supabase.ts, ...
│   ├── pages/
│   ├── pwa/
│   ├── types/
│   ├── App.tsx, main.tsx, index.css
├── supabase/                 migrations, Edge Functions (functions/_shared for Stripe helpers), SQL tests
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
- **Data rules (RLS, triggers, RPCs):** a new timestamped migration in `supabase/migrations/`
- **Server code that needs secrets:** an Edge Function in `supabase/functions/`
- **Database tests:** `supabase/tests/NN_*.sql` (run by `supabase/tests/run.sh`)
- **Frontend unit tests:** next to the code as `*.test.ts` (vitest)
- **Build/deployment checks:** `scripts/` and `.github/workflows/`

Avoid putting business rules directly inside large page components when a rule can be expressed as a reusable domain contract or enforced in Postgres.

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

Stored in Supabase Postgres: `profiles`, `business_cards`, `relationships`, `interactions`, `followups`, `billing_plans`, `payment_transactions`, `blog_posts`. Every table has RLS enabled with per-operation policies.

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

Plan state is `profiles.plan` (`free`, `pro`, `business`). Users cannot change it: `profiles_protect_role()` pins `role` and `plan` on every write from the `authenticated` role. Enforcement is in Postgres:

- free plan: up to two cards; the `enforce_card_limits` trigger raises `DC402` beyond that (the card builder shows the upgrade prompt on 402);
- paid features: `analytics`, `export`, `wallet`, `landing_pwa`, `crm_pipeline`, `multi_card`. `digicon_analytics()` and `digicon_card_export()` call `digicon_require_feature()`; the wallet Edge Functions use `digicon_check_capability('wallet.export')`; `landing_pwa` and `crm_pipeline` are listed but not gated (see Open items);
- `digicon_entitlements()` reports the feature matrix.

`src/lib/entitlements.ts` is a UX helper that mirrors these rules in the browser. The architectural rule is:

> **The client can explain a capability; the server must enforce it.**

### Payments

Stripe is the only payment provider. The Edge Functions call the Stripe REST API directly:

- the price book is `public.billing_plans` (`pro_monthly` at $11, `pro_yearly` at $111); the client sends only a plan id;
- `stripe-checkout` creates a one-time Checkout card payment. `origin_url` is the SPA URL including its base path; its scheme and host must be in `APP_ALLOWED_ORIGINS`, and the path is kept for the success and cancel URLs;
- `stripe-payment-status` reports payment state and settles a paid session if the webhook has not arrived yet;
- `stripe-webhook` verifies `Stripe-Signature` with `STRIPE_WEBHOOK_SECRET` (5-minute replay window) and grants the plan on a paid `checkout.session.completed` or `checkout.session.async_payment_succeeded`;
- both paths grant through `digicon_grant_payment()`, which is idempotent and executable only by the service role.

Each payment buys one term: `pro_monthly` adds a month and `pro_yearly` a year to `profiles.plan_expires_at`, counted from the later of today and the current expiry. `active_plan_for()` treats an expired plan as free, so every paid check lapses together. Payments are one-off (no automatic renewal); Billing shows the end date and lets the person extend. Admin grants are open-ended. Setup: [docs/stripe-setup.md](docs/stripe-setup.md).

### Plan vocabulary

The data layer uses `free | pro | business`. The frontend plan ids (`startup | starter | growth | enterprise`, `src/config/plans.ts`) are legacy; `src/lib/account.ts` maps `pro` to `growth` and `business` to `enterprise` as an interim measure.

## 9. Data contracts

| Path (as pages call it) | Served by |
|---|---|
| `GET /auth/me`, `PATCH /auth/profile` | `profiles` (own row) |
| `POST /auth/onboarding` | `digicon_complete_onboarding()` — saves the profile, creates the first card |
| `GET/POST /cards`, `PUT/DELETE /cards/:id` | `business_cards` (RLS; slug and counters owned by triggers) |
| `GET /cards/:id/export` | `digicon_card_export()` (paid) |
| `GET /public/cards/:slug` | `get_public_card()` — anon, published cards only, counts the view |
| `POST /public/cards/:slug/connect` | `connect_from_public_card()` — anon; lands as an inbound connection |
| `/relationships` CRUD, `/relationships/:id/interactions` | `relationships`, `relationships_with_next_action`, `interactions` |
| `/followups` list, create, patch, delete | `followups`, `followups_with_contact` |
| `GET /dashboard`, `GET /analytics` | `digicon_dashboard()`, `digicon_analytics()` (paid) |
| `GET /entitlements` | `digicon_entitlements()` |
| `GET /admin/stats`, `GET /admin/users`, `PATCH /admin/users/:id/plan` | `digicon_admin_*()` (admins only) |
| `GET /payments/plans` | `billing_plans` |
| `POST /payments/checkout`, `GET /payments/status/:id` | Edge Functions `stripe-checkout`, `stripe-payment-status` |

QR codes and vCards are generated in the browser from public card data (`src/lib/cardQr.ts`, `src/lib/cardAssets.ts`); the QR encodes `VITE_PUBLIC_APP_URL/c/:slug` (or the current deploy when unset).

### Design rule

When a capability changes system state, prefer:

```text
UI
 ↓
Domain contract (src/lib/api.ts path)
 ↓
RLS policy, trigger or SQL function (authoritative checks)
 ↓
Database mutation
```

Security-sensitive business logic must not live only inside React components.

### Public versus authenticated data

Anonymous visitors never query a table: they go through `get_public_card()` and `connect_from_public_card()`, which return only public fields (no `user_id`). Authenticated reads are scoped by RLS.

## 10. Security model

DigiCon treats security as a system property.

### Browser environment

Only `VITE_*` variables are exposed to the browser bundle.

Never expose:

- Stripe secret or webhook keys;
- the Supabase service-role key, the Google OAuth client secret or other server-only credentials;
- wallet signing keys.

### Authentication

Supabase Auth is the identity provider, with email + password and Google (PKCE flow). PostgREST and the Edge Functions validate the access token; Edge Functions re-check it with `auth.getUser()`. New users get a `profiles` row from `handle_new_user()`, which also takes the name and photo Google provides. Google setup: [docs/google-sign-in.md](docs/google-sign-in.md). DigiCon is also prepared to act as an OAuth 2.1 provider ("Sign in with DigiCon"): [docs/oauth-provider.md](docs/oauth-provider.md).

Supabase also sends every auth email (sign-up confirmation, password reset). Production needs custom SMTP and the right redirect URLs in the Supabase dashboard, or most new users never get a confirmation email: see [docs/auth-email.md](docs/auth-email.md).

### Production configuration

Edge Function secrets are set with `supabase secrets set` (see section 12). The Stripe functions answer `503` when `STRIPE_API_KEY` or `STRIPE_WEBHOOK_SECRET` is missing, and checkout rejects any return URL whose origin is not in `APP_ALLOWED_ORIGINS`.

### Authorization

RLS scopes every relationship, interaction, follow-up and card to its owner; inserts that point at someone else's relationship are rejected. Admin functions require `profiles.role = 'admin'` (shown as `super_admin` in the app). Paid features raise `DC402` (402) for free users.

### Payments

The webhook is verified with `STRIPE_WEBHOOK_SECRET`; the price book is in the database so clients cannot choose an amount; only the service role can write `payment_transactions` or call `digicon_grant_payment()`.

### Public data

Anonymous users see only the public-card projection and can submit the connect form for a card.

### CSV export

CSV output must safely escape quotes and guard against spreadsheet formula injection because contact fields are user-controlled.

### HTTP security

`netlify.toml` sets baseline security headers and a CSP. Changes to third-party integrations must be reflected in the CSP and verified in production.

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

The frontend variables are listed in `.env.example` (copy it to `.env`).

### Frontend (build-time, `VITE_*`)

| Variable | Required | Purpose |
|---|---:|---|
| `VITE_SUPABASE_URL` | Yes | Supabase project URL |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | One of these | Supabase publishable key (`sb_publishable_…`), preferred |
| `VITE_SUPABASE_ANON_KEY` | One of these | Legacy Supabase anon key, used when no publishable key is set |
| `VITE_PUBLIC_APP_URL` | No | Canonical origin (+ base path) encoded in QR codes and wallet passes, e.g. `https://digicon.asilvainnovations.com` |
| `VITE_STRIPE_TEST_MODE` | No | `true` shows the Stripe test-card hint on checkout outside `npm run dev` |
| `VITE_STRIPE_PUBLISHABLE_KEY` | No | Read only by the deprecated `StripeCheckoutButton` (see Open items) |

### Edge Function secrets (`supabase secrets set NAME=value`)

| Secret | Used by | Purpose |
|---|---|---|
| `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` | all | Provided automatically on hosted projects |
| `APP_ALLOWED_ORIGINS` | Stripe functions (and CORS) | Comma-separated SPA origins, e.g. `https://digicon.asilvainnovations.com,http://localhost:3000` |
| `STRIPE_API_KEY` | `stripe-checkout`, `stripe-payment-status` | Stripe secret key (`sk_live_…` / `sk_test_…`) |
| `STRIPE_WEBHOOK_SECRET` | `stripe-webhook` | Signing secret of the Stripe webhook endpoint (`whsec_…`) |
| `WALLET_ALLOWED_ORIGINS`, Apple/Google wallet keys | wallet functions | See the header comment of each function |

### Dashboard settings

- **Authentication → URL Configuration:** Site URL and Redirect URLs for every deployed origin plus `/login` (sign-up, reset and Google all come back to `<base>/login`).
- **Authentication → Sign In / Providers → Google:** client ID and secret ([docs/google-sign-in.md](docs/google-sign-in.md)).
- **Authentication → Emails → SMTP:** a real provider ([docs/auth-email.md](docs/auth-email.md)).

## 13. Local development

The tree needs Node 22+ and npm 11. npm 10 crashes on this dependency tree, so use `npx -y npm@11 ci`.

```bash
git clone https://github.com/secretariatlivable/digicon.git
cd digicon
npx -y npm@11 ci
npm run dev          # http://localhost:3000, against the Supabase project in .env
```

Optional local Supabase (Docker + Supabase CLI): `supabase start`, `supabase db reset` (applies `supabase/migrations`), `supabase functions serve`.

```bash
npm run typecheck    # tsc -b --noEmit
npm run lint         # oxlint
npm test             # vitest run (includes the Stripe helper tests)
npm run preflight    # aliased imports resolve; every referenced public/ asset exists
npm run build        # tsc -b && vite build
npm run check:functions   # deno check of the Edge Functions (Deno 2)
npm run preview      # serve the build on http://localhost:4173
```

Database tests against any PostgreSQL 15+:

```bash
PGHOST=localhost PGPORT=5432 PGUSER=postgres ./supabase/tests/run.sh
```

## 14. Database

Schema changes are timestamped, idempotent migrations in `supabase/migrations/`; every new table enables RLS with explicit per-operation policies in the same migration. Apply them with `supabase db push` (or paste a migration into the SQL editor). `supabase/tests/run.sh` applies every migration twice (idempotency) and runs the numbered assertion files, `01_…` to `99_report.sql`.

Super admins are set by confirmed email in `public.digicon_super_admins` (migration `20261215010000_super_admins_and_profile_links.sql`): Alvin Silva's `alvin.silva@asilvainnovations.com`, `alvin.silva@cognitioplus.com` and `alvinsilva77777@gmail.com`, titled "Systems Architect, Developer, Programmer". An account on the list becomes a super admin when it signs up with Google or confirms its email address; an unconfirmed address gets nothing. The table has RLS with no policies, so no client can read or change it: add an admin with a migration that inserts a row. Super admins always have Pro with no end date (`active_plan_for()` returns at least `pro` for `role = 'admin'`), so every paid feature works on their accounts. The Super Admin panel shows platform metrics (users, onboarded, Pro users, revenue, captures) and a per-account table (plan and end date, onboarding, cards, views, connections, open follow-ups, last active, amount paid) with filters such as *Pro · onboarded*. It shows counts only, never anyone's contacts or notes.

## 15. CI and quality gates

`.github/workflows/verify.yml` runs on pushes to `main` and on pull requests:

```text
frontend (Node 24 from .nvmrc)
  ├── npm ci
  ├── TypeScript typecheck (tsc -b --noEmit)
  ├── lint (oxlint)
  ├── vitest (npm test)
  ├── preflight (imports resolve; referenced public/ assets exist)
  └── Vite build

edge-functions
  └── deno check of every function in supabase/functions

migrations
  └── PostgreSQL migrations (twice, idempotency) + RLS and function assertions
```

A newer push to the same branch cancels the older run. GitHub Pages is not redeployed for changes that touch only Markdown, `docs/` or `supabase/`.

### Build output

The entry chunk is about 218 kB (66 kB gzipped). Long-lived vendor code is split into `vendor-react`, `vendor-supabase` and `vendor-query` chunks (preloaded), so a deploy that changes only app code leaves visitors' cached vendor chunks valid. Pages load on demand; the landing page's animation engine loads after first paint (`LazyMotion`); the QR encoder loads only on the share and wallet pages.

## 16. Deployment

DigiCon is one SPA plus one Supabase project.

**SPA.** Definitions exist for Netlify (`netlify.toml`), Vercel (`vercel.json`) and GitHub Pages (`.github/workflows/deploy-pages.yml`, published on pushes to `main`, served under `/digicon/`). Designate one canonical production platform and treat the others as secondary. All three build on Node 24 (`engines` in package.json, `.nvmrc`). Pages builds read the repository variables `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` or `VITE_SUPABASE_ANON_KEY`, and `VITE_PUBLIC_APP_URL`. In **Settings → Pages**, the source must be **GitHub Actions**: a branch source publishes the raw repository, not the build. Files in `public/` are referenced through `publicAsset()` so they resolve under `/digicon/` too.

**Supabase.**

```bash
supabase link --project-ref <project-ref>
supabase db push
supabase functions deploy stripe-checkout
supabase functions deploy stripe-payment-status
supabase functions deploy stripe-webhook --no-verify-jwt
supabase secrets set APP_ALLOWED_ORIGINS=… STRIPE_API_KEY=… STRIPE_WEBHOOK_SECRET=…
```

Before deployment, run `npm run typecheck`, `npm run lint`, `npm test`, `npm run preflight`, `npm run build`, `npm run check:functions` and `supabase/tests/run.sh`. Apply migrations **before** the SPA that needs them goes live. Then confirm:

1. hosting variables and Edge Function secrets are configured;
2. Supabase Auth redirect URLs include the deployed origin and base path (`<base>/login`), and Google is enabled;
3. the Stripe webhook points at `https://<project-ref>.supabase.co/functions/v1/stripe-webhook` and `STRIPE_WEBHOOK_SECRET` matches;
4. the CSP matches actual third-party integrations;
5. `/c/:slug` works anonymously;
6. protected routes require authentication;
7. plan limits cannot be bypassed through direct PostgREST calls.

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
```

For changes under `supabase/` (migrations, RLS, SQL functions):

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
| `docs/archive/` | Historical plans and specs (FastAPI era); recoverable deleted files are under the `archive/pre-cleanup-2026-12-16` tag |
| `supabase/migrations/20261215000000_supabase_backend_cutover.sql` | Authoritative data rules (RLS, triggers, RPCs) |
| `docs/stripe-setup.md`, `docs/google-sign-in.md`, `docs/oauth-provider.md` | Payments, Google sign-in and OAuth provider setup |
| `supabase/tests/README.md` | Database/RLS testing methodology |
| `.github/workflows/verify.yml` | CI quality gates |

## Open items

Known gaps on this branch. Each is a fact about the code, not a plan.

- Seven page files are not routed: `CardsPage`, `ContactsPage`, `SettingsPage`, `AnalyticsPage`, `EcoPage`, `Home`, `Dashboard` (kept by decision). `CardsPage`, `ContactsPage`, `AnalyticsPage` and `EcoPage` use the older `contacts`/`eco_stats` tables and the `create_business_card`/`update_business_card` RPCs; `Home` asks for `/status`, which no longer exists.
- Deprecated and not used by the app's pricing or onboarding path: `src/components/StripeCheckoutButton.tsx` (it invokes a `stripe-create-checkout-session` function that does not exist), `src/config/stripePlans.ts`, `src/lib/cardMutations.ts`, and the `subscriptions` table with the `startup/starter/growth/enterprise` vocabulary.
- Interim plan mapping in the frontend: `pro` maps to `growth` and `business` to `enterprise` (`src/lib/account.ts`). `UpgradeRequiredDialog` and `suggestedPlan` still name legacy tiers.
- Paid terms do not renew automatically (one-off Checkout payments, not Stripe subscriptions); there is no reminder email before a term ends.
- `landing_pwa` and `crm_pipeline` are listed as paid features but nothing on the server gates them.
- `connect_from_public_card()` is callable by anyone with a card slug and has no rate limit or bot check, and the connect form has no consent checkbox (Philippine Data Privacy Act).
- The Stripe round trip and Google sign-in have not been exercised against the live project from CI; both need the dashboard and secrets set first.
- Language preference is stored per browser (`localStorage`), not per account.
- The scope of the Eco feature is an undecided product item.
- Stale-tab chunk errors after a deploy show the error screen with Reload; there is no automatic self-heal yet.
- Two accessibility settings systems: the visible `src/a11y/AccessibilityBar.tsx` (key `digicon-accessibility-preferences`, `data-accessibility-*` attributes) and `src/lib/a11y.tsx` (`useA11y`, key `digicon.a11y.v1`, `a11y-*` classes with no CSS). Its panel `AccessibilityTools` is not rendered, so the bar's Reduce motion never reaches AuthPage's `calm`; `src/a11y/a11y.ts` is an unused third provider.

## Final principle

DigiCon should not try to win by becoming another generic digital-business-card clone.

It should win by owning what happens **after the card is shared**:

> **Capture the connection. Understand the relationship. Remember the next step. Measure what matters. Grow the network.**
