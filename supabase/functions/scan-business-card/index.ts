/**
 * DigiCon — read a photo of a paper business card.
 *
 * POST { image: <base64>, media_type: "image/jpeg" | "image/png" | "image/webp" }
 * with the user's Supabase JWT.
 * → { fields: { name?, position?, company?, email?, phone?, website?, address? }, remaining }
 *
 * The photo is sent to a vision model to read the text and is never stored or
 * logged. Each scan counts against a monthly quota (card_scans) *before* the
 * model is called, so failed or abandoned scans still count. That keeps the
 * provider bill bounded. The user reviews every field before anything is saved.
 *
 * Decision record: docs/adr/0001-business-card-photo-reading.md
 *
 * Secrets: ANTHROPIC_API_KEY (+ SUPABASE_*). Optional: CARD_SCAN_MODEL,
 * CARD_SCAN_LIMIT_FREE, CARD_SCAN_LIMIT_PAID (scans per month; 0 turns a tier off).
 */

import { adminClient, browserHandler, HttpError, required, requireUser } from "../_shared/supabaseClients.ts";
import {
  buildScanRequest,
  DEFAULT_CARD_SCAN_MODEL,
  extractFields,
  manilaMonthStart,
  MAX_SCAN_BODY_BYTES,
  monthlyLimit,
  ScanInputError,
  validateImage,
} from "../_shared/cardScan.ts";

async function readScanBody(req: Request): Promise<Record<string, unknown>> {
  const declared = Number(req.headers.get("Content-Length") ?? "0");
  if (declared > MAX_SCAN_BODY_BYTES) throw new HttpError(413, "That photo is too large.");
  const text = await req.text().catch(() => "");
  if (text.length > MAX_SCAN_BODY_BYTES) throw new HttpError(413, "That photo is too large.");
  try {
    const body = JSON.parse(text);
    return body && typeof body === "object" && !Array.isArray(body) ? body : {};
  } catch {
    throw new HttpError(400, "Invalid JSON body");
  }
}

Deno.serve(
  browserHandler(
    async (req) => {
      const user = await requireUser(req);
      const apiKey = required("ANTHROPIC_API_KEY");
      const body = await readScanBody(req);

      let image: ReturnType<typeof validateImage>;
      try {
        image = validateImage(body.image, body.media_type);
      } catch (cause) {
        if (cause instanceof ScanInputError) throw new HttpError(cause.status, cause.message);
        throw cause;
      }

      const admin = adminClient();
      const { data: paid, error: planError } = await admin.rpc("digicon_is_paid", { p_user_id: user.id });
      if (planError) throw planError;
      const limit = monthlyLimit(paid === true, {
        free: Deno.env.get("CARD_SCAN_LIMIT_FREE"),
        paid: Deno.env.get("CARD_SCAN_LIMIT_PAID"),
      });

      const { count, error: countError } = await admin
        .from("card_scans")
        .select("id", { count: "exact", head: true })
        .eq("user_id", user.id)
        .gte("created_at", manilaMonthStart());
      if (countError) throw countError;
      const used = count ?? 0;
      if (limit === 0) {
        throw new HttpError(
          402,
          paid === true
            ? "Card scanning is paused. Scan QR codes or type details in."
            : "Card scanning is part of DigiCon Pro. Scan QR codes for free, or type details in.",
          { remaining: 0 },
        );
      }
      if (used >= limit) {
        throw new HttpError(
          402,
          paid === true
            ? `You've used all ${limit} card scans this month. Scan QR codes or type details in until next month.`
            : `You've used your ${limit} free card scans this month. Upgrade to DigiCon Pro for more, or scan QR codes for free.`,
          { remaining: 0 },
        );
      }

      const { error: insertError } = await admin.from("card_scans").insert({ user_id: user.id });
      if (insertError) throw insertError;

      const model = Deno.env.get("CARD_SCAN_MODEL")?.trim() || DEFAULT_CARD_SCAN_MODEL;
      const response = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-api-key": apiKey,
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify(buildScanRequest(model, image.mediaType, image.data)),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) {
        // Status and error type only: never the request, which holds the image.
        console.error("[digicon] card scan provider error", response.status, result?.error?.type ?? "unknown");
        throw new HttpError(502, "We couldn't read that card right now. Try again, or type the details in.");
      }

      return { fields: extractFields(result), remaining: Math.max(0, limit - used - 1) };
    },
    { notConfigured: "Card scanning is not set up yet. Scan a QR code or type the details in." },
  ),
);
