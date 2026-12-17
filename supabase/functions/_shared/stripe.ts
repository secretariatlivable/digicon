/**
 * Pure helpers shared by the Stripe Edge Functions.
 *
 * Deliberately free of `Deno.*` and `npm:` imports so the same file runs under
 * Deno (Edge Functions) and under Vitest (src/lib/stripeShared.test.ts), which
 * is where these rules are tested.
 */

/* ------------------------------------------------------------------ */
/*  Origins, CORS and JSON responses                                   */
/* ------------------------------------------------------------------ */

/**
 * The live DigiCon site. Used only when no origin is configured, so that CORS
 * never answers with an empty Access-Control-Allow-Origin and wallet passes
 * never link to a domain DigiCon does not own.
 */
export const DEFAULT_APP_ORIGIN = "https://digicon.asilvainnovations.com";

/** Largest JSON body a browser-facing function reads (they all take a few ids). */
export const MAX_BROWSER_BODY_BYTES = 16 * 1024;

/** "https://a.com, https://b.com/" → ["https://a.com", "https://b.com"]. */
export function parseOrigins(raw: string | undefined | null): string[] {
  return (raw ?? "")
    .split(",")
    .map((value) => value.trim().replace(/\/+$/, "").toLowerCase())
    .filter((value) => value && value !== "*");
}

/**
 * The allowlist from the first setting that yields at least one origin
 * (APP_ALLOWED_ORIGINS, then the legacy WALLET_ALLOWED_ORIGINS), else the live
 * site. Never empty.
 */
export function resolveAllowedOrigins(...raws: Array<string | undefined | null>): string[] {
  for (const raw of raws) {
    const origins = parseOrigins(raw);
    if (origins.length > 0) return origins;
  }
  return [DEFAULT_APP_ORIGIN];
}

/**
 * The public SPA base URL (origin plus any deploy base path, no trailing
 * slash): PUBLIC_APP_URL when set, else the first allowed origin, else the
 * live site.
 */
export function publicAppUrl(envValue: string | undefined | null, allowedOrigins: string[]): string {
  const configured = (envValue ?? "").trim().replace(/\/+$/, "");
  if (configured) return configured;
  return allowedOrigins[0] ?? DEFAULT_APP_ORIGIN;
}

/**
 * The public card page for a card. The SPA route /c/:slug resolves cards by
 * slug (get_public_card), so the id is only a fallback for a card that has no
 * slug yet.
 */
export function publicCardUrl(appUrl: string, card: { id: unknown; slug?: unknown }): string {
  const slug = typeof card.slug === "string" ? card.slug.trim() : "";
  const key = slug || String(card.id ?? "");
  return `${appUrl.replace(/\/+$/, "")}/c/${encodeURIComponent(key)}`;
}

export function corsHeaders(origin: string | null, allowed: string[]): Record<string, string> {
  const match = origin && allowed.includes(origin.toLowerCase()) ? origin : (allowed[0] ?? DEFAULT_APP_ORIGIN);
  return {
    "Access-Control-Allow-Origin": match,
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
    "Cache-Control": "no-store",
  };
}

/**
 * JSON response, never cached. Stripe functions put errors in `detail` (the
 * shape src/lib/api.ts reads); wallet functions use `error` (src/lib/wallet.ts).
 */
export function jsonResponse(body: unknown, status: number, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Cache-Control": "no-store", ...headers, "Content-Type": "application/json" },
  });
}

/** True when the bytes start with the PNG signature (not, say, an SPA's index.html). */
export function isPng(bytes: Uint8Array): boolean {
  const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  return bytes.length > signature.length && signature.every((byte, index) => bytes[index] === byte);
}

const PATH_SEGMENT = /^[A-Za-z0-9._~-]+$/;

/**
 * Validates the SPA's origin_url and returns "<scheme>://<host>[/<base path>]".
 *
 * Only scheme + host are checked against the allowlist; the path is the SPA's
 * deploy base path (e.g. /digicon on GitHub Pages) and is kept, normalised, so
 * Stripe returns the user to the right place. Queries, fragments, credentials
 * and dot-segments are rejected. Returns null when the URL is not acceptable.
 */
export function returnBase(originUrl: string, allowed: string[]): string | null {
  let url: URL;
  try {
    url = new URL(originUrl.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  if (url.username || url.password || url.search || url.hash) return null;
  // `new URL` resolves "/a/../b" silently, so check the raw input for dot-segments.
  if (/(^|\/)\.{1,2}(\/|$|\?|#)/.test(originUrl.replace(/^[a-z]+:\/\/[^/]*/i, ""))) return null;
  const origin = `${url.protocol}//${url.host}`.toLowerCase();
  if (!allowed.includes(origin)) return null;
  const segments = url.pathname.split("/").filter(Boolean);
  if (segments.some((segment) => !PATH_SEGMENT.test(segment))) return null;
  return origin + segments.map((segment) => `/${segment}`).join("");
}

/* ------------------------------------------------------------------ */
/*  Tokens from OAuth clients ("Sign in with DigiCon")                 */
/* ------------------------------------------------------------------ */

/**
 * The OAuth client a Supabase access token was issued to, or null for the
 * person's own DigiCon session. Call only AFTER Supabase Auth has validated
 * the token (auth.getUser): this reads the payload, it does not verify it.
 * Such tokens are identity-only in DigiCon (see the
 * 20261216000000_oauth_clients_identity_only migration).
 */
export function oauthClientId(bearerToken: string): string | null {
  const payload = bearerToken.replace(/^Bearer\s+/i, "").split(".")[1];
  if (!payload) return null;
  try {
    const base64 = payload.replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
    const claims = JSON.parse(atob(padded)) as { client_id?: unknown };
    return typeof claims.client_id === "string" && claims.client_id ? claims.client_id : null;
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ */
/*  Stripe REST helpers                                                */
/* ------------------------------------------------------------------ */

type FormValue = string | number | boolean | null | undefined | FormValue[] | { [key: string]: FormValue };

/** Stripe's bracketed form encoding: {a: {b: [1]}} → "a[b][0]=1". */
export function stripeForm(params: Record<string, FormValue>): string {
  const pairs: string[] = [];
  const walk = (prefix: string, value: FormValue) => {
    if (value === null || value === undefined) return;
    if (Array.isArray(value)) {
      value.forEach((item, index) => walk(`${prefix}[${index}]`, item));
    } else if (typeof value === "object") {
      for (const [key, inner] of Object.entries(value)) walk(`${prefix}[${key}]`, inner);
    } else {
      pairs.push(`${encodeURIComponent(prefix)}=${encodeURIComponent(String(value))}`);
    }
  };
  for (const [key, value] of Object.entries(params)) walk(key, value);
  return pairs.join("&");
}

export type PlanRow = { id: string; label: string; amount: number | string; currency: string };

/** The Checkout Session body for a one-off card payment of a DigiCon plan. */
export function checkoutSessionParams(plan: PlanRow, base: string, userId: string): Record<string, FormValue> {
  return {
    mode: "payment",
    // Cards settle synchronously. Delayed methods would also be granted via
    // checkout.session.async_payment_succeeded, but are not offered.
    payment_method_types: ["card"],
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: plan.currency || "usd",
          unit_amount: Math.round(Number(plan.amount) * 100),
          product_data: { name: plan.label },
        },
      },
    ],
    success_url: `${base}/payment/success?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${base}/payment/cancel`,
    client_reference_id: userId,
    metadata: { user_id: userId, plan_id: plan.id },
  };
}

/* ------------------------------------------------------------------ */
/*  Webhook signatures                                                 */
/* ------------------------------------------------------------------ */

export const GRANTING_EVENTS = ["checkout.session.completed", "checkout.session.async_payment_succeeded"];

function toHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function hmacSha256Hex(secret: string, payload: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return toHex(await crypto.subtle.sign("HMAC", key, encoder.encode(payload)));
}

/**
 * Verifies a `Stripe-Signature` header ("t=…,v1=…[,v1=…]") against the raw
 * body, rejecting timestamps outside the tolerance window (replay protection).
 */
export async function verifyStripeSignature(
  payload: string,
  header: string | null,
  secret: string,
  nowSeconds: number = Math.floor(Date.now() / 1000),
  toleranceSeconds = 300,
): Promise<boolean> {
  if (!header || !secret) return false;
  let timestamp: number | null = null;
  const signatures: string[] = [];
  for (const part of header.split(",")) {
    const [key, value] = part.trim().split("=", 2);
    if (key === "t" && value && /^\d+$/.test(value)) timestamp = Number(value);
    if (key === "v1" && value) signatures.push(value);
  }
  if (timestamp === null || signatures.length === 0) return false;
  if (Math.abs(nowSeconds - timestamp) > toleranceSeconds) return false;
  const expected = await hmacSha256Hex(secret, `${timestamp}.${payload}`);
  return signatures.some((signature) => timingSafeEqual(signature, expected));
}
