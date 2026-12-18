# Notifications, languages and theme Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** In-app notifications for every relevant DigiCon feature, English/Filipino switching, and Light/Dark/System themes for the signed-in app.

**Architecture:** Postgres creates notification rows (triggers + a daily function), storing `kind` + `data`; the React app reads them over Supabase (RLS) and Realtime and renders text in the reader's language. Languages use the existing `src/lib/i18n.ts` dictionary through a new provider; theme uses the existing `ThemeProvider` plus a light token palette.

**Tech Stack:** Supabase Postgres/RLS/Realtime, pg_cron (optional), React 19 + Vite + TanStack Query, Tailwind v4 tokens, Vitest, `supabase/tests` SQL harness.

**Spec:** `docs/superpowers/specs/2026-12-18-notifications-languages-theme-design.md`

## Global Constraints

- Languages: `'en' | 'fil'` only. Default `en`.
- Themes: `'light' | 'dark' | 'system'`; default `system`. Public card, landing and marketing pages stay dark.
- Daily job time: 07:00 Asia/Manila (`0 23 * * *` UTC).
- Nudge: card-captured connection 3 days old with no follow-up. Expiry warnings: 7 days and 1 day. Retention: read notifications older than 90 days are deleted.
- Billing and account categories cannot be turned off. Others default on. `admin` category only reaches super admins.
- Clients never insert notifications. Every scheduled notification has a `dedupe_key`.
- Copy rules: "Connections" not leads, "Relationship Workspace" not CRM.
- Verification bar: `npm run typecheck`, `npm run lint` (0), `npm test`, `npm run preflight`, `npm run build`, `bash supabase/tests/run.sh`.

## Review Focus

1. Realtime drops (laptop sleeps, network change): the bell must be right after reconnect → refetch the list on `SUBSCRIBED` and on window focus (Task 4 test: `refetches unread count when the channel re-subscribes`).
2. Unknown or future `kind` from the database (older app build): must render a generic line, not crash (Task 2 test: `unknown kind falls back to generic text`).
3. Running the daily job twice the same day, or after a missed day: no duplicates (Task 1 assertion: `daily job is idempotent`).
4. Translation key missing in Filipino: show English, never the raw key (Task 3 test: `missing fil key falls back to en`).
5. Theme set to System while OS flips at night: page follows without reload; stored choice survives reload with no flash (Task 6 test: `system theme follows matchMedia change`).

---

### Task 1: Database — notifications, triggers, daily job, announcements

**Files:**
- Create: `supabase/migrations/20261218030000_notifications.sql`
- Create: `supabase/tests/04_notifications.sql`

**Interfaces:**
- Produces tables: `notifications(id uuid, user_id uuid, kind text, category text, data jsonb, title text, body text, link text, dedupe_key text, read_at timestamptz, created_at timestamptz)`; `announcements(id, title, body, link, audience text check in ('all','paid','free'), created_by, created_at)`; `profiles.notification_prefs jsonb default '{}'`.
- Produces functions:
  - `digicon_notify(p_user uuid, p_kind text, p_category text, p_data jsonb default '{}', p_link text default '', p_dedupe text default null, p_title text default null, p_body text default null) returns uuid` — SECURITY DEFINER, not executable by clients; skips when `notification_prefs->>category = 'false'` unless category in (`billing`,`account`); `ON CONFLICT (user_id, dedupe_key) DO NOTHING`.
  - `digicon_run_daily_notifications() returns jsonb` (counts per kind) — callable by `service_role` and via `digicon_admin_run_daily_notifications()` for admins.
  - `digicon_admin_announce(p_title text, p_body text, p_link text, p_audience text) returns integer` (recipients) — admins only (`digicon_require_admin()`).
  - `digicon_mark_all_notifications_read() returns integer`.
- Triggers: relationships AFTER INSERT where `source='public_card'` → `connection.new` (data: name, company, message; link `/contacts/<id>`); profiles AFTER UPDATE OF plan, plan_expires_at → `billing.activated` (free→paid), `billing.changed` (admin path: `current_setting('digicon.admin_action', true)='on'`, set inside `digicon_admin_set_plan` via redefinition), `admin.paid` to super admins; profiles AFTER UPDATE OF onboarded false→true → `account.welcome`; profiles AFTER INSERT → `admin.signup` to super admins; blog_posts AFTER INSERT/UPDATE when published becomes true and `published_at` was null → `blog.published` to all users (dedupe `blog:<id>`).
- RLS: select/delete own; update own restricted to `read_at` via column grant `GRANT UPDATE (read_at)`. Add to `supabase_realtime` publication when it exists. Schedule pg_cron when the extension is available (DO block, idempotent `cron.unschedule` by name `digicon-daily-notifications`).

- [ ] **Step 1: Write the failing assertions** in `04_notifications.sql` using `test.ok` / `test.must_fail`:
  `client cannot insert notifications`; `owner sees only own notifications`; `owner can mark read but cannot change kind`; `public card capture notifies the owner` (call `connect_from_public_card` as anon, expect one `connection.new` with data->>'name'); `disabled connections category suppresses connection.new`; `billing ignores opt-out`; `daily job: due-today digest counts 2`; `daily job is idempotent` (run twice, same row count); `nudge only for public_card relationship ≥3 days old without follow-up`; `expiring 7d and 1d each once`; `expired plan notifies once`; `announce: non-admin rejected`; `announce audience paid reaches only paid`; `blog first publish notifies, re-publish does not`; `admin.signup reaches super admins only`; `read notifications older than 90 days deleted`.
- [ ] **Step 2: Run** `bash supabase/tests/run.sh` against a local cluster → FAIL (relation notifications does not exist).
- [ ] **Step 3: Write the migration** (header comment block: overview, tables, security; idempotent).
- [ ] **Step 4: Run** `bash supabase/tests/run.sh` → "All assertions passed", migrations idempotent.
- [ ] **Step 5: Commit** `feat(db): notifications, triggers, daily job and announcements`.

### Task 2: Client data layer and notification text

**Files:**
- Create: `src/lib/notifications.ts`, `src/lib/notificationText.ts`, `src/lib/notificationText.test.ts`
- Modify: `src/types/index.ts` (add `AppNotification`, `NotificationCategory`, `NotificationPrefs`)

**Interfaces:**
- Produces `type NotificationCategory = 'connections'|'followups'|'billing'|'account'|'announcements'|'admin'`; `interface AppNotification { id; kind: string; category: NotificationCategory; data: Record<string, unknown>; title: string|null; body: string|null; link: string; read_at: string|null; created_at: string }`.
- `notifications.ts`: `listNotifications(limit=50): Promise<AppNotification[]>`, `unreadCount(): Promise<number>`, `markRead(id)`, `markAllRead(): Promise<number>`, `deleteNotification(id)`, `subscribeNotifications(userId, onInsert: (n) => void, onStatus: (s: string) => void): () => void` (Realtime `postgres_changes` INSERT filter `user_id=eq.<id>`), `saveNotificationPrefs(prefs)`, `announce(title, body, link, audience)`, `runDailyNotifications()`.
- `notificationText.ts`: `notificationText(n: AppNotification, t: Translate, lang: Language): { title: string; body: string; icon: NotificationIcon }`; `type Translate = (key: TranslationKey, vars?: Record<string, string|number>) => string`.

- [ ] **Step 1: Tests** — `renders connection.new with name and company`; `followups.due pluralises (1 vs 3)`; `billing.expiring formats date in en-PH / fil-PH`; `announcement uses stored title/body`; `unknown kind falls back to generic text`; `missing data fields never print "undefined"`.
- [ ] **Step 2: Run** `npx vitest run src/lib/notificationText.test.ts` → FAIL.
- [ ] **Step 3: Implement** both modules (Supabase calls follow existing inline style; no `user_id` filters except the Realtime filter, which Realtime requires).
- [ ] **Step 4: Run** → PASS. **Step 5: Commit** `feat: notification data layer and localized text`.

### Task 3: Languages — provider and dictionary

**Files:**
- Modify: `src/lib/i18n.ts` (add keys: `notif.*`, `settings.*`, `theme.*`, `lang.*`, shell nav labels matching current AppShell labels; `{var}` interpolation)
- Create: `src/lib/i18nContext.tsx`, `src/lib/i18n.test.ts`
- Modify: `src/main.tsx` (wrap with `I18nProvider` inside `AuthProvider`), `src/lib/auth.tsx` (remove `useLanguage` duplicate; profile `language` read/write)

**Interfaces:**
- Produces `translate(key, lang, vars?)`; `I18nProvider`; `useI18n(): { lang: Language; setLang(l): Promise<void>; t: Translate; locale: 'en-PH'|'fil-PH' }`. `setLang` writes localStorage `digicon.language`, sets `<html lang>`, and updates `profiles.language` when signed in. Initial: profile.language → localStorage → `navigator.language` starts with `fil`/`tl` → `en`.

- [ ] **Step 1: Tests** — `missing fil key falls back to en`; `interpolates {name}`; `unknown key returns key only in dev-safe form (the key string)`; `every en key has a fil entry` (dictionary completeness).
- [ ] **Step 2–4:** run FAIL → implement → PASS. **Step 5: Commit** `feat(i18n): language provider with profile sync`.

### Task 4: Notification centre UI

**Files:**
- Create: `src/components/notifications/NotificationBell.tsx`, `src/components/notifications/NotificationList.tsx`, `src/pages/Notifications.tsx`, `src/hooks/useNotifications.ts`, `src/hooks/useNotifications.test.tsx` (happy-dom)
- Modify: `src/components/layout/AppShell.tsx` (bell in desktop sidebar header and mobile header), `src/App.tsx` (protected route `/notifications`)

**Interfaces:**
- `useNotifications(): { items; unread; isLoading; markRead(id); markAllRead(); remove(id) }` — TanStack Query keys `['notifications']`, `['notifications','unread']`; subscribes once per user; on insert: prepend, increment unread, `toast()` with localized title and a "View" action; on `SUBSCRIBED` and window `focus`: invalidate; sets `document.title` prefix `(n) `.

- [ ] **Step 1: Tests** — `refetches unread count when the channel re-subscribes`; `insert event prepends and increments unread`; `markAllRead zeroes unread optimistically`.
- [ ] **Step 2–4:** FAIL → implement → PASS (bell: popover with latest 8, "Mark all read", "See all"; page: filter All/Unread + category chips, grouped Today/Earlier, delete). **Step 5: Commit** `feat: notification bell and page`.

### Task 5: Settings and Admin controls

**Files:**
- Modify: `src/pages/Settings.tsx` (sections: Notifications toggles per category with billing/account shown locked; Language; Theme), `src/pages/Admin.tsx` (+ `src/components/admin/Announcements.tsx`: composer with audience, preview, recent list, "Send daily notifications now")

- [ ] **Step 1:** Extend `src/components/admin/AdminPanels.test.ts` pattern or add `Announcements.test.tsx`: `announce button disabled until title present`; `audience defaults to all`.
- [ ] **Step 2–4:** FAIL → implement → PASS. **Step 5: Commit** `feat: notification, language and theme settings; admin announcements`.

### Task 6: Theme

**Files:**
- Modify: `index.html` (remove hard `class="dark"`; inline pre-paint script reading `digicon-theme`), `src/index.css` (light palette under `:root:not(.dark)` / `.light`), `src/components/theme-provider.tsx` (profile sync optional via callback; theme-color `#050b1c`/`#f5f8ff`), `src/components/ui/sonner.tsx` (use our `useTheme`), `src/main.tsx` (wrap `ThemeProvider`), public layouts (`PublicLayout`, public card page) wrap in `<div className="dark">`
- Modify: signed-in pages/components with hard-coded dark utilities (`text-white`→`text-foreground`, `bg-white/5|10`→`bg-foreground/5|10`, `border-white/10|15`→`border-border`, `bg-[#071227]/80`→`bg-sidebar/80`), keeping white text on filled brand buttons.
- Test: `src/components/theme-provider.test.tsx` (happy-dom)

- [ ] **Step 1: Tests** — `system theme follows matchMedia change`; `stored theme applied on mount`; `setTheme persists and toggles html class`.
- [ ] **Step 2–4:** FAIL → implement → PASS; screenshot Dashboard, Follow-ups, Settings, Notifications in light and dark via the throwaway Chrome harness. **Step 5: Commit** `feat(theme): light, dark and system`.

### Task 7: Translate the listed surfaces

**Files:** `AppShell.tsx`, `Settings.tsx`, `DashboardPage.tsx`, `FollowUps.tsx`, `Notifications.tsx` + notification components, `AuthPage`/auth pages routed in `App.tsx`.

- [ ] **Step 1:** Replace visible literals with `t('…')`; add keys en + fil (completeness test from Task 3 guards fil).
- [ ] **Step 2:** `npm test` (completeness passes), screenshot shell + Settings in Filipino.
- [ ] **Step 3: Commit** `feat(i18n): translate shell, settings, dashboard, follow-ups, notifications, auth`.

### Task 8: Verify and ship

- [ ] Full verification bar (Global Constraints). Chrome harness: bell live insert (mock), light/dark/system, fil.
- [ ] Push branch, open PR listing untranslated pages, Filipino review note, and "run Deploy Supabase after merge".
