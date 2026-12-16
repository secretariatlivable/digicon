# DigiCon as an OAuth 2.1 provider ("Sign in with DigiCon")

Supabase's OAuth 2.1 server lets other applications sign people in with their
DigiCon account. The consent screen is implemented at **`/oauth/consent`**
(`src/pages/OAuthConsent.tsx`).

## Endpoints

| Endpoint | URL |
|---|---|
| Authorization | `https://pqjdhquhkuetyomgleul.supabase.co/auth/v1/oauth/authorize` |
| Token | `https://pqjdhquhkuetyomgleul.supabase.co/auth/v1/oauth/token` |
| JWKS | `https://pqjdhquhkuetyomgleul.supabase.co/auth/v1/.well-known/jwks.json` |
| OIDC discovery | `https://pqjdhquhkuetyomgleul.supabase.co/auth/v1/.well-known/openid-configuration` |

Client applications should read the discovery document instead of hard-coding the
other three, and verify ID tokens against the JWKS.

## What a connected app can see

**Identity only.** Supabase gives a connected app an ordinary user access token plus
a `client_id` claim, and by default every row-level security policy would accept it.
DigiCon closes that: migration `20261216000000_oauth_clients_identity_only.sql`
adds a restrictive `first_party_only` policy to every table, and the admin and
paid-feature functions and the Edge Functions refuse tokens that carry `client_id`.

So an approved app gets who the person is (the ID token and `/auth/v1/userinfo`,
limited to the scopes approved: `openid`, `email`, `profile`) and nothing else: not
their cards, connections, notes, follow-ups or payments. The consent screen says so.

To give one partner app data access later, add a permissive policy naming its
`client_id` and relax `digicon_first_party()` for that client only, never for all.

## Setup (dashboard)

1. **Authentication → OAuth Server:** enable it and set the authorization path to
   `/oauth/consent` (the site URL is the base). Leave dynamic client registration off.
2. **Register each client:** name, redirect URIs, and whether it is public (PKCE) or
   confidential. Give the app its `client_id` (and secret, if confidential).
3. **Authentication → URL Configuration:** the Site URL must be the production app
   (`https://digicon.asilvainnovations.com`), so the consent route resolves there.

## The flow

1. The app sends the person to the authorization endpoint.
2. Supabase redirects to `/oauth/consent?authorization_id=…`.
3. Signed out? The page sends them to `/login?returnTo=…` and back after sign-in
   (email or Google).
4. They see the app's name, where they will return, and what it will be able to see,
   then choose **Allow** or **Deny**.
5. Supabase returns the redirect URL; the page sends them back to the app with a code
   (or an error if denied), which the app exchanges at the token endpoint.

Local development: `supabase/config.toml` enables `[auth.oauth_server]` with the same
path.
