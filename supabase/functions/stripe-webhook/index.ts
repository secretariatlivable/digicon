/**
 * DigiCon — Stripe webhook.
 *
 * Deployed with verify_jwt = false: Stripe cannot present a Supabase JWT.
 * Authenticity comes from the Stripe-Signature header, verified against
 * STRIPE_WEBHOOK_SECRET with a 5-minute replay window. Unsigned or forged
 * requests get 400 and change nothing.
 *
 * Point the Stripe endpoint at
 *   https://<project-ref>.supabase.co/functions/v1/stripe-webhook
 * with the events checkout.session.completed and
 * checkout.session.async_payment_succeeded.
 *
 * Secrets: STRIPE_WEBHOOK_SECRET (+ SUPABASE_*)
 */

import { adminClient } from "../_shared/supabaseClients.ts";
import { GRANTING_EVENTS, jsonResponse, verifyStripeSignature } from "../_shared/stripe.ts";

Deno.serve(async (req) => {
  if (req.method !== "POST") return jsonResponse({ detail: "Method not allowed" }, 405, { Allow: "POST" });

  const secret = Deno.env.get("STRIPE_WEBHOOK_SECRET")?.trim();
  if (!secret) return jsonResponse({ detail: "Stripe webhook is not configured." }, 503);

  const payload = await req.text();
  if (!(await verifyStripeSignature(payload, req.headers.get("Stripe-Signature"), secret))) {
    return jsonResponse({ detail: "Invalid webhook signature" }, 400);
  }

  let event: { type?: string; data?: { object?: Record<string, unknown> } };
  try {
    event = JSON.parse(payload);
  } catch {
    return jsonResponse({ detail: "Invalid payload" }, 400);
  }

  const session = event.data?.object ?? {};
  if (event.type && GRANTING_EVENTS.includes(event.type) && session.payment_status === "paid") {
    const metadata = (session.metadata ?? {}) as Record<string, string>;
    const { error } = await adminClient().rpc("digicon_grant_payment", {
      p_session_id: String(session.id ?? ""),
      p_user_id: metadata.user_id ?? null,
      p_plan_id: metadata.plan_id ?? null,
    });
    if (error) {
      // An orphan session without usable metadata can never be granted, so
      // acknowledge it instead of making Stripe retry for three days.
      console.error("[digicon] grant failed", session.id, error);
      if (error.code !== "22023") return jsonResponse({ detail: "Grant failed" }, 500);
    }
  }

  return jsonResponse({ status: "ok" }, 200);
});
