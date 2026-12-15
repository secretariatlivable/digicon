# DigiCon as an OAuth 2.1 provider ("Sign in with DigiCon")

Supabase's OAuth 2.1 server lets other applications sign users in with their DigiCon
account. The project's endpoints:

| Endpoint | URL |
|---|---|
| Authorization | `https://pqjdhquhkuetyomgleul.supabase.co/auth/v1/oauth/authorize` |
| Token | `https://pqjdhquhkuetyomgleul.supabase.co/auth/v1/oauth/token` |
| JWKS | `https://pqjdhquhkuetyomgleul.supabase.co/auth/v1/.well-known/jwks.json` |
| OIDC discovery | `https://pqjdhquhkuetyomgleul.supabase.co/auth/v1/.well-known/openid-configuration` |

Client applications should read the discovery document rather than hard-coding the
other three, and verify ID tokens against the JWKS.

The consent screen is planned at `/oauth/consent` on
`https://digicon.asilvainnovations.com`. That route is **not implemented yet**: until it
exists, set the authorization path in Dashboard → Authentication → OAuth Server only
once the page ships, or the flow stops at a 404.
