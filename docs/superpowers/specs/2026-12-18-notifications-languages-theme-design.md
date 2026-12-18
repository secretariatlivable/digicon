# Notifications, languages and theme — design

Approved by Alvin, 2026-12-18. "Notifications for User Updates" means **both** activity
on a user's own account and announcements from the Super Admin; every relevant feature
gets notifications. Calls marked *(my call)* were not discussed and can be changed.

## Why

DigiCon's chain is Identity → Share → Connect → Capture → Organize → **Follow up** →
Measure → Grow. Capture now works, but nothing tells the owner it happened, and nothing
brings them back when a follow-up is due. Notifications close that loop and serve the
north-star metric (meaningful connections). Languages and theme make the app feel
native to Philippine professionals and comfortable to use daily.

## Goals

1. An in-app notification centre: bell with unread count, live updates, list page,
   mark read / mark all read, per-category preferences.
2. Notifications for every relevant feature (catalogue below).
3. English and Filipino, switchable, remembered on the profile.
4. Light, Dark and System themes for the signed-in app, no flash on load.

## Non-goals (this round)

- Email and phone push delivery *(designed for: the same rows can be sent later)*.
- Languages beyond English and Filipino.
- Light mode on marketing pages and public cards *(my call: they keep the dark brand
  look; a public card keeps the look its owner designed)*.

## Anti-goals

- Notification spam. Every scheduled nudge is deduplicated, digests are grouped
  (one "3 follow-ups due today", not three), and users can turn categories off.
- Anything that makes captured data feel like the platform's: notifications link into
  the user's own workspace, and announcements never expose other users' data.
- Clients forging notifications. Rows are created only by database functions and
  triggers; clients can read, mark read, and delete their own.

## Notification catalogue

| Category | Kind | When | Text (en) |
| --- | --- | --- | --- |
| connections | `connection.new` | A visitor shares their details from your public card (instant) | "Maria Santos connected with you" · company / message |
| connections | `connection.nudge` | A card-captured connection is 3 days old with no follow-up planned (daily, once per connection) | "Follow up with Maria while it's fresh" |
| followups | `followups.due` | Follow-ups due today (daily 07:00 Manila, one digest) | "You have 3 follow-ups due today" |
| followups | `followups.overdue` | Pending follow-ups past due (daily digest) | "2 follow-ups are overdue" |
| billing | `billing.activated` | A paid plan starts (payment confirmed or admin grant) | "Your Pro plan is active until 18 Jan 2027" |
| billing | `billing.expiring` | Paid plan ends in 7 days, and again in 1 day | "Your Pro plan ends in 7 days" |
| billing | `billing.expired` | Plan returned to Free | "Your Pro plan has ended" |
| billing | `billing.changed` | Super Admin changes your plan | "Your plan was changed to Free" |
| account | `account.welcome` | Onboarding completed | "Welcome to DigiCon" + next step (share your card) |
| announcements | `announcement` | Super Admin publishes an announcement (audience: everyone / paid / free) | Admin-written title and body |
| announcements | `blog.published` | A blog article is published for the first time | "New on the blog: <title>" |
| admin | `admin.signup` | A new user signs up (super admins only) | "New user: Ana Reyes" |
| admin | `admin.paid` | A user starts a paid plan (super admins only) | "Ana Reyes upgraded to Pro" |

Every kind carries a link (the connection, /followups, /billing, /blog/<slug>, …).
Billing and account notifications can't be switched off *(my call: they're about the
user's money and access)*; the others are on by default.

## How it works

**Data.** `notifications` (user_id, kind, category, data jsonb, title/body only for
admin-written announcements, link, dedupe_key, read_at, created_at). RLS: own rows only
for select, update of `read_at`, and delete; no client insert. Unique
(user_id, dedupe_key) makes every scheduled job idempotent. `announcements` keeps the
admin's history. Preferences live in `profiles.notification_prefs` (jsonb).

**Creation.** One SECURITY DEFINER function, `digicon_notify(...)`, checks preferences
and dedupe. Triggers call it: relationships insert from a public card, profile plan
changes, onboarding completion, blog first publish, new profile. A daily function
(`digicon_run_daily_notifications`) handles digests, nudges and expiry, scheduled with
pg_cron at 07:00 Manila when the extension is available, and also callable by admins.
It also deletes read notifications older than 90 days.

**Language.** System notifications store `kind` + `data`, and the app renders the text
in the reader's language, so switching language translates old notifications too.
Announcements are shown as written.

**Delivery.** Supabase Realtime on `notifications` (RLS-scoped): the bell count updates
live, and a toast appears for new items. The tab title shows the unread count.

**Languages.** An `I18nProvider` over the existing English/Filipino dictionary, with
the choice saved to `profiles.language` (the column already exists) and to the browser
for signed-out visitors. Translated this round *(my call)*: navigation and header, the
notification centre, Settings, Dashboard, Follow-ups, and auth screens. Other pages
stay English until moved over, listed in the PR. Filipino text is machine-assisted and
needs a native speaker's review before launch.

**Theme.** Wire the existing `ThemeProvider` (Light / Dark / System, saved locally and
to the profile), add a real light palette, replace hard-coded dark colours in the
signed-in app with theme tokens, set the theme before first paint, and fix the toast
component (it reads a theme library that isn't installed).

## Approaches considered

1. **Server-rendered text** (store final English strings): simplest, but old
   notifications can't follow a language switch. Rejected.
2. **Kind + data, rendered on the client** (chosen): language-correct, compact,
   and the same rows can later feed email/push.
3. **Client-side derived notifications** (compute "due today" in the browser): no
   schema, but nothing is delivered when the user isn't looking, and there's no
   read state. Rejected.

## Left to the builder

Exact copy, icons, list grouping by day, Realtime reconnection details, and which
hard-coded colours map to which tokens.
