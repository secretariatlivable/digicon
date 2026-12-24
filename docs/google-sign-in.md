# Google sign-in

"Continue with Google" is on the login and sign-up pages (`src/pages/AuthPage.tsx`,
`signInWithGoogle` in `src/lib/auth.tsx`). It uses Supabase Auth with the PKCE flow:
the browser goes to Google, comes back to `<base>/login?returnTo=…`, and Supabase
exchanges the code. New users get a `profiles` row from `handle_new_user()`, which
takes Google's `name`/`full_name` and `picture`/`avatar_url`, and then go through
onboarding like any other account.

The code needs no change to switch it on. Google itself is enabled in two consoles.

## 1. Google Cloud Console

1. APIs & Services → OAuth consent screen: app name **DigiCon**, support email,
   authorised domain `digicon.online` (and `supabase.co`). Scopes: `openid`,
   `email`, `profile` only.
2. APIs & Services → Credentials → Create credentials → OAuth client ID →
   **Web application**.
   - Authorised JavaScript origins:
     - `https://www.digicon.online`
     - `https://digicon.online`
     - `http://localhost:3000`
   - Authorised redirect URI (exactly this; it is Supabase's callback, not the app's):
     - `https://pqjdhquhkuetyomgleul.supabase.co/auth/v1/callback`
3. Copy the **Client ID** and **Client secret**.

## 2. Supabase dashboard

1. [Authentication → Sign In / Providers → Google](https://supabase.com/dashboard/project/pqjdhquhkuetyomgleul/auth/providers?provider=Google):
   turn it on, paste the Client ID and Client secret, save. Leave "Skip nonce check" off.
2. Authentication → URL Configuration:
   - Site URL: `https://www.digicon.online`
   - Redirect URLs (the app sends users back to `/login`):
     - `https://www.digicon.online/**`
     - `https://digicon.online/**`
     - `http://localhost:3000/**`
     - any preview or GitHub Pages origin you use, e.g. `https://secretariatlivable.github.io/digicon/**`

A redirect URL that is missing from the list does not fail loudly: Supabase falls back
to the Site URL, so the user lands on the home page instead of `/login`.

## 3. Local Supabase (optional)

`supabase/config.toml` has `[auth.external.google]` reading
`SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID` and `SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET`
from `.env`. Add `http://127.0.0.1:54321/auth/v1/callback` as an extra redirect URI on
the Google client for local testing.

## Checking it

1. Open `/login`, choose **Continue with Google**, pick an account.
2. You return to `/login` and are forwarded to `/onboarding` (new account) or
   `/dashboard`.
3. In the SQL editor: `select email, full_name, avatar_url, plan from profiles order by created_at desc limit 1;`
   shows the Google name and photo, plan `free`.

If you land on `/login?error_description=…`, the app shows "Google sign-in failed";
the description names the cause (usually a redirect URI mismatch in step 1.2).
