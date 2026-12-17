/**
 * DigiCon — report (and, if Stripe says it is paid, settle) a checkout.
 *
 * POST { session_id } with the user's Supabase JWT.
 * → { session_id, status, payment_status }
 *
 * The success page polls this. When the webhook has not arrived yet, the
 * session is checked with Stripe directly and granted through the same
 * idempotent digicon_grant_payment() the webhook uses.
 *
 * Secrets: STRIPE_API_KEY (+ SUPABASE_*)
 */

import { adminClient, browserHandler, HttpError, readJson, requireUser, stripeRequest } from "../_shared/supabaseClients.ts";

type Transaction = { session_id: string; user_id: string; plan_id: string; status: string; payment_status: string };

Deno.serve(
  browserHandler(async (req) => {
    const user = await requireUser(req);
    const body = await readJson(req);
    const sessionId = typeof body.session_id === "string" ? body.session_id.slice(0, 255) : "";
    if (!sessionId) throw new HttpError(400, "session_id is required");

    const admin = adminClient();
    const load = () =>
      admin
        .from("payment_transactions")
        .select("session_id, user_id, plan_id, status, payment_status")
        .eq("session_id", sessionId)
        .eq("user_id", user.id)
        .maybeSingle<Transaction>();

    let { data: record } = await load();
    if (!record) throw new HttpError(404, "Transaction not found");

    if (record.payment_status !== "paid") {
      try {
        const remote = await stripeRequest("GET", `/checkout/sessions/${encodeURIComponent(sessionId)}`);
        if (remote.payment_status === "paid") {
          const { error } = await admin.rpc("digicon_grant_payment", {
            p_session_id: sessionId,
            p_user_id: record.user_id,
            p_plan_id: record.plan_id,
          });
          if (error) throw error;
          record = (await load()).data ?? record;
        }
      } catch (cause) {
        // Transient Stripe error or Stripe not configured: report the stored state.
        console.error("[digicon] status check failed", cause);
      }
    }

    return { session_id: sessionId, status: record.status, payment_status: record.payment_status };
  }, { notConfigured: "Payments are not configured for this deployment." }),
);
