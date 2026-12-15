# Stripe setup

DigiCon charges through Stripe Checkout (one-time card payment) from three Supabase
Edge Functions. PayPal is not supported.

| Function | JWT | Does |
|---|---|---|
| `stripe-checkout` | required | Creates a Checkout Session for a `billing_plans` row, records `payment_transactions` |
| `stripe-payment-status` | required | Polled by `/payment/success`; settles a paid session if the webhook is late |
| `stripe-webhook` | **off** (Stripe signs instead) | Verifies `Stripe-Signature`, grants the plan |

All three grant through `public.digicon_grant_payment()`, which is idempotent: a
replayed webhook or a double poll upgrades the account once.

## 1. Deploy

```bash
supabase link --project-ref pqjdhquhkuetyomgleul
supabase db push
supabase functions deploy stripe-checkout
supabase functions deploy stripe-payment-status
supabase functions deploy stripe-webhook --no-verify-jwt
```

## 2. Webhook endpoint

Stripe Dashboard → Developers → Webhooks → Add endpoint:

- URL: `https://pqjdhquhkuetyomgleul.supabase.co/functions/v1/stripe-webhook`
- Events: `checkout.session.completed`, `checkout.session.async_payment_succeeded`

Copy the endpoint's signing secret (`whsec_…`).

## 3. Secrets

```bash
supabase secrets set \
  STRIPE_API_KEY=sk_test_... \
  STRIPE_WEBHOOK_SECRET=whsec_... \
  APP_ALLOWED_ORIGINS=https://digicon.asilvainnovations.com,http://localhost:3000
```

`APP_ALLOWED_ORIGINS` lists every origin the SPA is served from (add the GitHub Pages
origin if you use it). Checkout refuses any other return URL.

## 4. Prices

Prices are rows in `public.billing_plans` (`pro_monthly` $11, `pro_yearly` $111). Change
them with a migration, never from the client.

## 5. Test the round trip

1. Sign in as a free user, open `/pricing`, pick Pro → `/checkout` → Pay.
2. Pay with `4242 4242 4242 4242`, any future date, any CVC.
3. `/payment/success` polls `stripe-payment-status` and shows the upgrade.
4. SQL editor: `select plan from profiles where email = '…';` → `pro`, and
   `select * from payment_transactions order by created_at desc limit 1;` → `paid`.
5. Stripe Dashboard → the webhook shows a `200` delivery.

Each payment buys one term (a month or a year) and extends
`profiles.plan_expires_at` from the later of today and the current expiry. When the
term ends, every paid feature locks again until the person pays to extend; there is no
automatic renewal. Check with
`select plan, plan_expires_at from profiles where email = '…';`.
