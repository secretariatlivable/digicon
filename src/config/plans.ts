/**
 * Frontend plan tiers used by the marketing and gating UI.
 *
 * The billable plans themselves live in Supabase (`public.billing_plans`,
 * charged through Stripe) and an account's plan is `profiles.plan`
 * ('free' | 'pro' | 'business'); src/lib/account.ts maps it onto these tiers.
 */
export type DigiConPlanId = "startup" | "starter" | "growth" | "enterprise";
