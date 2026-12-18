// DigiCon's data layer on Supabase.
//
// Pages call apiGet/apiPost/apiPut/apiPatch/apiDelete with the same paths they
// used against the old FastAPI backend. Each path is routed here to a Supabase
// table or view (scoped by RLS), an RPC, or an Edge Function. Failures surface
// as ApiError with an HTTP-style status (402 upgrade required, 404 not found,
// …), so page code that branches on `err.status` works unchanged.
//
// Server-side rules live in supabase/migrations/20261215000000_supabase_backend_cutover.sql.
import { FunctionsFetchError, FunctionsHttpError } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";
import {
  CARD_COLUMNS,
  cardFromRow,
  cardRowFromInput,
  followUpFromRow,
  friendlyPgMessage,
  matchPath,
  profileUpdateFromPatch,
  relationshipFromRow,
  relationshipWrite,
  searchTerm,
  statusForPgCode,
  userFromProfile,
  type CardRow,
  type ProfilePatch,
  type ProfileRow,
} from "@/lib/dataMappers";
import type { CardInput, FollowUpInput, RelationshipInput } from "@/types";

/**
 * Absolute URL for an in-app path, including the deploy base path (e.g. /digicon/ on
 * GitHub Pages). Use it for links that leave the router: share URLs, Stripe return URLs,
 * Supabase email and OAuth redirects.
 */
export function appUrl(path: string): string {
  const base = import.meta.env.BASE_URL || "/";
  const joined = `${base.replace(/\/+$/, "")}/${path.replace(/^\/+/, "")}`;
  return new URL(joined, window.location.origin).href;
}

/** Reads a human-readable reason from an error body shaped `{ detail: "…" }`. */
function detailMessage(body: unknown): string | null {
  if (body && typeof body === "object" && "detail" in body) {
    const detail = (body as { detail: unknown }).detail;
    if (typeof detail === "string" && detail.trim()) return detail;
  }
  return null;
}

export class ApiError extends Error {
  status: number;
  body: unknown;

  constructor(status: number, body: unknown) {
    super(detailMessage(body) ?? `request failed with ${status}`);
    this.name = "ApiError";
    this.status = status;
    this.body = body;
  }
}

export type RequestOptions = {
  /** Reject after this many milliseconds (with a TimeoutError). */
  timeoutMs?: number;
};

/* ------------------------------------------------------------------ */
/*  Error plumbing                                                     */
/* ------------------------------------------------------------------ */

type PgError = { code?: string; message: string; details?: string | null; hint?: string | null };

function pgFail(error: PgError): never {
  // The raw message stays on the console for diagnosis; people get one they can act on.
  console.error("[DigiCon] database error", error.code, error.message, error.details ?? "");
  throw new ApiError(statusForPgCode(error.code), { detail: friendlyPgMessage(error), code: error.code });
}

/** Unwraps a PostgREST result, throwing ApiError on failure. */
function must<T>(result: { data: T | null; error: PgError | null }): T {
  if (result.error) pgFail(result.error);
  return result.data as T;
}

function notFound(what: string): never {
  throw new ApiError(404, { detail: `${what} not found` });
}

async function invokeFunction<T>(name: string, body: unknown): Promise<T> {
  const { data, error } = await supabase.functions.invoke<T>(name, { body: body as Record<string, unknown> });
  if (!error) return data as T;
  if (error instanceof FunctionsHttpError) {
    const response = error.context as Response;
    const errBody = await response.json().catch(() => null);
    throw new ApiError(response.status, errBody);
  }
  if (error instanceof FunctionsFetchError) {
    throw new ApiError(503, { detail: "The service is unreachable. Please try again." });
  }
  throw new ApiError(500, { detail: error.message });
}

async function currentUserId(): Promise<string> {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session?.user) throw new ApiError(401, { detail: "Not authenticated" });
  return session.user.id;
}

/* ------------------------------------------------------------------ */
/*  Account                                                            */
/* ------------------------------------------------------------------ */

async function getMe() {
  const userId = await currentUserId();
  const found = must(
    // "*" rather than a column list: an account still loads if a newer migration
    // (for example profile links) has not reached this database yet.
    await supabase.from("profiles").select("*").eq("id", userId).maybeSingle<ProfileRow>(),
  );
  if (found) return userFromProfile(found);

  // Accounts created before the provisioning trigger existed have no row yet.
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new ApiError(401, { detail: "Not authenticated" });
  const meta = user.user_metadata ?? {};
  const created = must(
    await supabase
      .from("profiles")
      .insert({
        id: user.id,
        email: user.email ?? "",
        full_name: String(meta.full_name ?? meta.name ?? "").slice(0, 80),
        company_name: String(meta.company_name ?? "").slice(0, 120),
      })
      .select("*")
      .single<ProfileRow>(),
  );
  return userFromProfile(created);
}

/* ------------------------------------------------------------------ */
/*  Relationship Workspace helpers                                     */
/* ------------------------------------------------------------------ */

async function getRelationship(id: string) {
  const row = must(await supabase.from("relationships_with_next_action").select("*").eq("id", id).maybeSingle());
  if (!row) notFound("Relationship");
  return relationshipFromRow(row);
}

async function getFollowUp(id: string) {
  const row = must(await supabase.from("followups_with_contact").select("*").eq("id", id).maybeSingle());
  if (!row) notFound("Follow-up");
  return followUpFromRow(row);
}

/* ------------------------------------------------------------------ */
/*  Routes                                                             */
/* ------------------------------------------------------------------ */

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
type Ctx = { params: Record<string, string>; query: URLSearchParams; body: unknown };
type Route = [Method, string, (ctx: Ctx) => Promise<unknown>];

const OK = { ok: true } as const;

const routes: Route[] = [
  /* ---- account ---- */
  ["GET", "/auth/me", () => getMe()],
  [
    "POST",
    "/auth/onboarding",
    async ({ body }) => {
      const b = body as Record<string, string>;
      must(
        await supabase.rpc("digicon_complete_onboarding", {
          p_name: b.name ?? "",
          p_title: b.title ?? "",
          p_company: b.company ?? "",
          p_phone: b.phone ?? "",
          p_avatar_url: b.avatar_url ?? "",
          p_networking_goal: b.networking_goal ?? "",
          p_template: b.template ?? "founder",
        }),
      );
      return getMe();
    },
  ],
  [
    "PATCH",
    "/auth/profile",
    async ({ body }) => {
      const update = profileUpdateFromPatch(body as ProfilePatch);
      if (Object.keys(update).length) {
        const userId = await currentUserId();
        must(await supabase.from("profiles").update(update).eq("id", userId));
      }
      return getMe();
    },
  ],
  ["GET", "/entitlements", async () => must(await supabase.rpc("digicon_entitlements"))],

  /* ---- cards ---- */
  [
    "GET",
    "/cards",
    async () =>
      must(await supabase.from("business_cards").select(CARD_COLUMNS).order("created_at").limit(100)).map((row) =>
        cardFromRow(row as unknown as CardRow),
      ),
  ],
  [
    "POST",
    "/cards",
    async ({ body }) =>
      cardFromRow(
        must(
          await supabase
            .from("business_cards")
            .insert(cardRowFromInput(body as CardInput))
            .select(CARD_COLUMNS)
            .single<CardRow>(),
        ),
      ),
  ],
  [
    "PUT",
    "/cards/:id",
    async ({ params, body }) => {
      const row = must(
        await supabase
          .from("business_cards")
          .update(cardRowFromInput(body as CardInput))
          .eq("id", params.id)
          .select(CARD_COLUMNS)
          .maybeSingle<CardRow>(),
      );
      if (!row) notFound("Card");
      return cardFromRow(row);
    },
  ],
  [
    "DELETE",
    "/cards/:id",
    async ({ params }) => {
      const rows = must(await supabase.from("business_cards").delete().eq("id", params.id).select("id"));
      if (!rows.length) notFound("Card");
      return OK;
    },
  ],
  [
    "GET",
    "/cards/:id/export",
    async ({ params }) => must(await supabase.rpc("digicon_card_export", { p_card_id: params.id })),
  ],

  /* ---- public card (anon) ---- */
  ["GET", "/public/cards/:slug", async ({ params }) => must(await supabase.rpc("get_public_card", { p_slug: params.slug }))],
  [
    "POST",
    "/public/cards/:slug/connect",
    async ({ params, body }) => {
      const b = body as Record<string, string>;
      return must(
        await supabase.rpc("connect_from_public_card", {
          p_slug: params.slug,
          p_name: b.name ?? "",
          p_email: b.email ?? "",
          p_phone: b.phone ?? "",
          p_company: b.company ?? "",
          p_position: b.position ?? "",
          p_met_at: b.met_at ?? "",
          p_message: b.message ?? "",
        }),
      );
    },
  ],

  /* ---- relationships ---- */
  [
    "GET",
    "/relationships",
    async ({ query }) => {
      let req = supabase.from("relationships_with_next_action").select("*");
      const status = query.get("status");
      const tag = query.get("tag");
      const q = searchTerm(query.get("q") ?? "");
      if (status) req = req.eq("status", status);
      if (tag) req = req.contains("tags", [tag]);
      if (q) req = req.or(`name.ilike.*${q}*,company.ilike.*${q}*,event.ilike.*${q}*`);
      return must(await req.order("created_at", { ascending: false }).limit(500)).map(relationshipFromRow);
    },
  ],
  [
    "POST",
    "/relationships",
    async ({ body }) => {
      // A scan may label the capture; anything else (public_card included) is
      // recorded as manual by the database guard trigger.
      const requested = (body as { source?: unknown }).source;
      const source = requested === "qr_scan" || requested === "card_scan" ? requested : "manual";
      const row = must(
        await supabase
          .from("relationships")
          .insert({ ...relationshipWrite(body as RelationshipInput), source })
          .select("id")
          .single<{ id: string }>(),
      );
      return getRelationship(row.id);
    },
  ],
  ["GET", "/relationships/:id", ({ params }) => getRelationship(params.id)],
  [
    "PUT",
    "/relationships/:id",
    async ({ params, body }) => {
      const rows = must(
        await supabase
          .from("relationships")
          .update(relationshipWrite(body as RelationshipInput))
          .eq("id", params.id)
          .select("id"),
      );
      if (!rows.length) notFound("Relationship");
      return getRelationship(params.id);
    },
  ],
  [
    "DELETE",
    "/relationships/:id",
    async ({ params }) => {
      // Interactions and follow-ups go with it (ON DELETE CASCADE).
      const rows = must(await supabase.from("relationships").delete().eq("id", params.id).select("id"));
      if (!rows.length) notFound("Relationship");
      return OK;
    },
  ],
  [
    "GET",
    "/relationships/:id/interactions",
    async ({ params }) =>
      must(
        await supabase
          .from("interactions")
          .select("id, relationship_id, kind, summary, created_at")
          .eq("relationship_id", params.id)
          .order("created_at", { ascending: false })
          .limit(200),
      ),
  ],
  [
    "POST",
    "/relationships/:id/interactions",
    async ({ params, body }) => {
      const b = body as { kind: string; summary: string };
      return must(
        await supabase
          .from("interactions")
          .insert({ relationship_id: params.id, kind: b.kind, summary: b.summary })
          .select("id, relationship_id, kind, summary, created_at")
          .single(),
      );
    },
  ],

  /* ---- follow-ups ---- */
  [
    "GET",
    "/followups",
    async ({ query }) => {
      let req = supabase.from("followups_with_contact").select("*");
      const status = query.get("status");
      if (status) req = req.eq("status", status);
      return must(await req.order("due_date").limit(500)).map(followUpFromRow);
    },
  ],
  [
    "POST",
    "/followups",
    async ({ body }) => {
      const b = body as FollowUpInput;
      const row = must(
        await supabase
          .from("followups")
          .insert({
            relationship_id: b.relationship_id,
            title: b.title,
            kind: b.kind ?? "Task",
            due_date: b.due_date,
            notes: b.notes ?? "",
            status: b.status ?? "Pending",
          })
          .select("id")
          .single<{ id: string }>(),
      );
      return getFollowUp(row.id);
    },
  ],
  [
    "PATCH",
    "/followups/:id",
    async ({ params, body }) => {
      const rows = must(
        await supabase
          .from("followups")
          .update({ status: (body as { status: string }).status })
          .eq("id", params.id)
          .select("id"),
      );
      if (!rows.length) notFound("Follow-up");
      return getFollowUp(params.id);
    },
  ],
  [
    "DELETE",
    "/followups/:id",
    async ({ params }) => {
      const rows = must(await supabase.from("followups").delete().eq("id", params.id).select("id"));
      if (!rows.length) notFound("Follow-up");
      return OK;
    },
  ],

  /* ---- insights ---- */
  ["GET", "/dashboard", async () => must(await supabase.rpc("digicon_dashboard"))],
  ["GET", "/analytics", async () => must(await supabase.rpc("digicon_analytics"))],

  /* ---- admin (every function re-checks the admin role) ---- */
  ["GET", "/admin/stats", async () => must(await supabase.rpc("digicon_admin_stats"))],
  ["GET", "/admin/users", async () => must(await supabase.rpc("digicon_admin_users"))],
  [
    "PATCH",
    "/admin/users/:id/plan",
    async ({ params, body }) =>
      must(
        await supabase.rpc("digicon_admin_set_plan", {
          p_user_id: params.id,
          p_plan: (body as { plan: string }).plan,
        }),
      ),
  ],

  /* ---- payments (Stripe, via Edge Functions) ---- */
  [
    "GET",
    "/payments/plans",
    async () =>
      must(await supabase.from("billing_plans").select("id, label, amount, period").order("sort_order")).map(
        (p) => ({ ...p, amount: Number(p.amount) }),
      ),
  ],
  /* ---- capture ---- */
  ["POST", "/scan/card", ({ body }) => invokeFunction("scan-business-card", body)],

  ["POST", "/payments/checkout", ({ body }) => invokeFunction("stripe-checkout", body)],
  [
    "GET",
    "/payments/status/:sessionId",
    ({ params }) => invokeFunction("stripe-payment-status", { session_id: params.sessionId }),
  ],
];

async function request<T>(method: Method, path: string, body?: unknown, options: RequestOptions = {}): Promise<T> {
  const [pathname, search = ""] = path.split("?", 2);
  for (const [routeMethod, pattern, handler] of routes) {
    if (routeMethod !== method) continue;
    const params = matchPath(pattern, pathname);
    if (!params) continue;
    const work = handler({ params, query: new URLSearchParams(search), body }) as Promise<T>;
    if (!options.timeoutMs) return work;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new DOMException(`${method} ${pathname} timed out`, "TimeoutError")),
        options.timeoutMs,
      );
    });
    try {
      return await Promise.race([work, timeout]);
    } finally {
      clearTimeout(timer);
    }
  }
  throw new ApiError(404, { detail: `No data route for ${method} ${pathname}` });
}

export const apiGet = <T>(path: string, options?: RequestOptions) => request<T>("GET", path, undefined, options);
export const apiPost = <T>(path: string, body?: unknown) => request<T>("POST", path, body ?? null);
export const apiPut = <T>(path: string, body?: unknown) => request<T>("PUT", path, body ?? null);
export const apiPatch = <T>(path: string, body?: unknown) => request<T>("PATCH", path, body ?? null);
export const apiDelete = <T>(path: string) => request<T>("DELETE", path);

/** The paths this layer serves, for tests and diagnostics. */
export const API_ROUTES: ReadonlyArray<readonly [Method, string]> = routes.map(([m, p]) => [m, p] as const);
