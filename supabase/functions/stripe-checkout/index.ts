/**
 * DigiCon — start a Stripe Checkout Session for a DigiCon plan.
 *
 * POST { plan_id, origin_url } with the user's Supabase JWT.
 * → { checkout_url, session_id }
 *
 * The client only ever sends a plan id: the amount comes from
 * public.billing_plans. origin_url is validated against APP_ALLOWED_ORIGINS so
 * Stripe can only return the user to DigiCon.
 *
 * Secrets: STRIPE_API_KEY, APP_ALLOWED_ORIGINS (+ SUPABASE_*)
 */

import {
  adminClient,
  ALLOWED_ORIGINS,
  browserHandler,
  HttpError,
  readJson,
  requireUser,
  stripeRequest,
} from "../_shared/supabaseClients.ts";
import { checkoutSessionParams, returnBase, stripeForm, type PlanRow } from "../_shared/stripe.ts";

Deno.serve(
  browserHandler(async (req) => {
    const user = await requireUser(req);
    const body = await readJson(req);
    const planId = typeof body.plan_id === "string" ? body.plan_id.slice(0, 40) : "";
    const originUrl = typeof body.origin_url === "string" ? body.origin_url.slice(0, 300) : "";

    const admin = adminClient();
    const { data: plan, error: planError } = await admin
      .from("billing_plans")
      .select("id, label, amount, currency")
      .eq("id", planId)
      .eq("active", true)
      .maybeSingle<PlanRow>();
    if (planError) throw planError;
    if (!plan) throw new HttpError(400, "Unknown plan");

    const base = returnBase(originUrl, ALLOWED_ORIGINS);
    if (!base) throw new HttpError(400, "Unsupported origin");

    const session = await stripeRequest(
      "POST",
      "/checkout/sessions",
      stripeForm(checkoutSessionParams(plan, base, user.id)),
    );
    const sessionId = String(session.id ?? "");
    const checkoutUrl = String(session.url ?? "");
    if (!sessionId || !checkoutUrl) throw new HttpError(502, "Could not create checkout session");

    const { error: insertError } = await admin.from("payment_transactions").insert({
      session_id: sessionId,
      user_id: user.id,
      plan_id: plan.id,
      amount: plan.amount,
      currency: plan.currency || "usd",
    });
    // Not fatal: the webhook restores a missing row from the session metadata.
    if (insertError) console.error("[digicon] could not record transaction", insertError);

    return { checkout_url: checkoutUrl, session_id: sessionId };
  }, { notConfigured: "Payments are not configured for this deployment." }),
);
