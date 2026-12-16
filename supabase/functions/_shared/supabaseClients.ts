/**
 * Supabase clients and request plumbing for DigiCon's Edge Functions.
 *
 * Required secrets (set with `supabase secrets set`; SUPABASE_* are provided
 * automatically on hosted projects):
 *   SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY
 *   APP_ALLOWED_ORIGINS   comma-separated SPA origins, e.g.
 *                         https://digicon.asilvainnovations.com,http://localhost:3000
 */

import { createClient, type SupabaseClient, type User } from "npm:@supabase/supabase-js@2.120.0";
import { corsHeaders, jsonResponse, oauthClientId, parseOrigins } from "./stripe.ts";

export const ALLOWED_ORIGINS = parseOrigins(
  Deno.env.get("APP_ALLOWED_ORIGINS") ?? Deno.env.get("WALLET_ALLOWED_ORIGINS") ?? "",
);

export function required(name: string): string {
  const value = Deno.env.get(name)?.trim();
  if (!value) throw new HttpError(503, `${name} is not configured.`);
  return value;
}

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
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
  // Apps signed in through "Sign in with DigiCon" get identity only, never payments.
  if (oauthClientId(authorization)) throw new HttpError(403, "Not available to connected apps");
  return data.user;
}

/**
 * Wraps a browser-facing handler: CORS preflight, POST only, JSON errors in
 * the `{ detail }` shape, and no internal error text leaking to the client.
 */
export function browserHandler(handler: (req: Request) => Promise<unknown>) {
  return async (req: Request): Promise<Response> => {
    const cors = corsHeaders(req.headers.get("Origin"), ALLOWED_ORIGINS);
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (req.method !== "POST") return jsonResponse({ detail: "Method not allowed" }, 405, cors);
    try {
      return jsonResponse(await handler(req), 200, cors);
    } catch (cause) {
      if (cause instanceof HttpError) return jsonResponse({ detail: cause.message }, cause.status, cors);
      console.error("[digicon] unhandled error", cause);
      return jsonResponse({ detail: "Something went wrong. Please try again." }, 500, cors);
    }
  };
}

export async function readJson(req: Request): Promise<Record<string, unknown>> {
  try {
    const body = await req.json();
    return body && typeof body === "object" ? (body as Record<string, unknown>) : {};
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
