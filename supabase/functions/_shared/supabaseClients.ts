/**
 * Supabase clients and request plumbing for DigiCon's Edge Functions.
 *
 * Required secrets (set with `supabase secrets set`; SUPABASE_* are provided
 * automatically on hosted projects):
 *   SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY
 *   APP_ALLOWED_ORIGINS   comma-separated SPA origins, e.g.
 *                         https://digicon.asilvainnovations.com,http://localhost:3000
 *                         (WALLET_ALLOWED_ORIGINS is still read as a legacy
 *                         fallback; with neither set, only the live site is allowed)
 * Optional:
 *   PUBLIC_APP_URL        public SPA base URL used in wallet passes; defaults to
 *                         the first allowed origin
 */

import { createClient, type SupabaseClient, type User } from "npm:@supabase/supabase-js@2.120.0";
import {
  corsHeaders,
  jsonResponse,
  MAX_BROWSER_BODY_BYTES,
  oauthClientId,
  publicAppUrl,
  resolveAllowedOrigins,
} from "./stripe.ts";

export const ALLOWED_ORIGINS = resolveAllowedOrigins(
  Deno.env.get("APP_ALLOWED_ORIGINS"),
  Deno.env.get("WALLET_ALLOWED_ORIGINS"),
);

/** The public SPA base URL (no trailing slash). Never a domain DigiCon does not own. */
export function appUrl(): string {
  return publicAppUrl(Deno.env.get("PUBLIC_APP_URL"), ALLOWED_ORIGINS);
}

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    /** Extra fields merged into the error body, e.g. { upgradeRequired: true }. */
    public extra: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

/**
 * An operator misconfiguration (missing secret or asset). Answered with 503;
 * the missing name goes to the logs only, never to the caller.
 */
export class ConfigError extends HttpError {
  constructor(public missing: string) {
    super(503, "This service is not configured for this deployment.");
  }
}

export function required(name: string): string {
  const value = Deno.env.get(name)?.trim();
  if (!value) throw new ConfigError(name);
  return value;
}

/** Service-role client: bypasses RLS. Only for server-owned writes. */
export function adminClient(): SupabaseClient {
  return createClient(required("SUPABASE_URL"), required("SUPABASE_SERVICE_ROLE_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** The signed-in caller, validated by Supabase Auth itself. */
export async function requireUser(req: Request): Promise<User> {
  const authorization = req.headers.get("Authorization") ?? "";
  if (!/^Bearer\s+\S+/i.test(authorization)) throw new HttpError(401, "Not authenticated");
  const client = createClient(required("SUPABASE_URL"), required("SUPABASE_ANON_KEY"), {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await client.auth.getUser();
  if (error || !data.user) throw new HttpError(401, "Not authenticated");
  // Apps signed in through "Sign in with DigiCon" get identity only: no payments, no wallet passes.
  if (oauthClientId(authorization)) throw new HttpError(403, "Not available to connected apps");
  return data.user;
}

export type BrowserHandlerOptions = {
  /** Key carrying the error message: `detail` (src/lib/api.ts) or `error` (src/lib/wallet.ts). */
  errorKey?: "detail" | "error";
  /** Message for unexpected failures (500). */
  internalError?: string;
  /** Message for a ConfigError (503). */
  notConfigured?: string;
};

/**
 * Wraps a browser-facing handler: CORS preflight, POST only, JSON errors in
 * the `{ [errorKey]: message }` shape, and no internal error text leaking to
 * the client.
 */
export function browserHandler(
  handler: (req: Request) => Promise<unknown>,
  {
    errorKey = "detail",
    internalError = "Something went wrong. Please try again.",
    notConfigured,
  }: BrowserHandlerOptions = {},
) {
  return async (req: Request): Promise<Response> => {
    const cors = corsHeaders(req.headers.get("Origin"), ALLOWED_ORIGINS);
    const fail = (message: string, status: number, extra: Record<string, unknown> = {}, headers = cors) =>
      jsonResponse({ ...extra, [errorKey]: message }, status, headers);

    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (req.method !== "POST") return fail("Method not allowed", 405, {}, { ...cors, Allow: "POST, OPTIONS" });
    try {
      return jsonResponse(await handler(req), 200, cors);
    } catch (cause) {
      if (cause instanceof ConfigError) {
        console.error("[digicon] not configured:", cause.missing);
        return fail(notConfigured ?? cause.message, 503);
      }
      if (cause instanceof HttpError) return fail(cause.message, cause.status, cause.extra);
      console.error("[digicon] unhandled error", cause);
      return fail(internalError, 500);
    }
  };
}

/** Reads a JSON object body of at most MAX_BROWSER_BODY_BYTES. */
export async function readJson(req: Request): Promise<Record<string, unknown>> {
  const declared = Number(req.headers.get("Content-Length") ?? "0");
  if (declared > MAX_BROWSER_BODY_BYTES) throw new HttpError(413, "Request body too large");
  let text: string;
  try {
    text = await req.text();
  } catch {
    throw new HttpError(400, "Invalid JSON body");
  }
  if (new TextEncoder().encode(text).byteLength > MAX_BROWSER_BODY_BYTES) {
    throw new HttpError(413, "Request body too large");
  }
  try {
    const body = JSON.parse(text);
    return body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
  } catch {
    throw new HttpError(400, "Invalid JSON body");
  }
}

/** Calls the Stripe REST API with the secret key. */
export async function stripeRequest(
  method: "GET" | "POST",
  path: string,
  form?: string,
): Promise<Record<string, unknown>> {
  const headers: Record<string, string> = { Authorization: `Bearer ${required("STRIPE_API_KEY")}` };
  const init: RequestInit =
    method === "POST"
      ? { method, headers: { ...headers, "Content-Type": "application/x-www-form-urlencoded" }, body: form ?? "" }
      : { method, headers };
  const response = await fetch(`https://api.stripe.com/v1${path}`, init);
  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    console.error("[digicon] Stripe API error", response.status, body?.error);
    throw new HttpError(502, "Could not reach Stripe. Please try again.");
  }
  return body;
}
