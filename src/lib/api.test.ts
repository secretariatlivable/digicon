import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// A stand-in Supabase client that records what the data layer asks for.
const calls: { rpc: [string, unknown][]; functions: [string, unknown][] } = { rpc: [], functions: [] };
let rpcResult: { data: unknown; error: unknown } = { data: null, error: null };
let rpcDelayMs = 0;

vi.mock("@/lib/supabase", () => ({
  supabase: {
    rpc: (name: string, args: unknown) => {
      calls.rpc.push([name, args]);
      return new Promise((resolve) => setTimeout(() => resolve(rpcResult), rpcDelayMs));
    },
    functions: {
      invoke: async (name: string, options: { body: unknown }) => {
        calls.functions.push([name, options.body]);
        return { data: { ok: true }, error: null };
      },
    },
    auth: { getSession: async () => ({ data: { session: null } }) },
  },
}));

const { API_ROUTES, ApiError, apiGet, apiPatch, apiPost, appUrl } = await import("@/lib/api");

beforeEach(() => {
  calls.rpc = [];
  calls.functions = [];
  rpcResult = { data: null, error: null };
  rpcDelayMs = 0;
});

describe("appUrl", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("builds an absolute URL at the site root when BASE_URL is /", () => {
    vi.stubEnv("BASE_URL", "/");
    vi.stubGlobal("window", { location: { origin: "https://app.example.com" } });
    expect(appUrl("/login")).toBe("https://app.example.com/login");
    expect(appUrl("c/jane")).toBe("https://app.example.com/c/jane");
  });

  it("keeps the deploy base path when BASE_URL is /digicon/", () => {
    vi.stubEnv("BASE_URL", "/digicon/");
    vi.stubGlobal("window", { location: { origin: "https://user.github.io" } });
    expect(appUrl("/login?mode=reset")).toBe("https://user.github.io/digicon/login?mode=reset");
    expect(appUrl("/c/jane")).toBe("https://user.github.io/digicon/c/jane");
    expect(appUrl("")).toBe("https://user.github.io/digicon/");
  });
});

describe("ApiError", () => {
  it("uses a string detail as its message", () => {
    expect(new ApiError(400, { detail: "Unsupported origin" }).message).toBe("Unsupported origin");
  });

  it("falls back to the status when detail is not a string", () => {
    expect(new ApiError(422, { detail: [{ msg: "x" }] }).message).toBe("request failed with 422");
    expect(new ApiError(500, null).message).toBe("request failed with 500");
  });
});

describe("Supabase routing", () => {
  it("serves every path the pages call (the former FastAPI surface)", () => {
    const served = API_ROUTES.map(([m, p]) => `${m} ${p}`);
    for (const route of [
      "GET /auth/me", "POST /auth/onboarding", "PATCH /auth/profile", "GET /entitlements",
      "GET /cards", "POST /cards", "PUT /cards/:id", "DELETE /cards/:id", "GET /cards/:id/export",
      "GET /public/cards/:slug", "POST /public/cards/:slug/connect",
      "GET /relationships", "POST /relationships", "GET /relationships/:id", "PUT /relationships/:id",
      "DELETE /relationships/:id", "GET /relationships/:id/interactions", "POST /relationships/:id/interactions",
      "GET /followups", "POST /followups", "PATCH /followups/:id", "DELETE /followups/:id",
      "GET /dashboard", "GET /analytics", "GET /admin/stats", "GET /admin/users", "PATCH /admin/users/:id/plan",
      "GET /payments/plans", "POST /payments/checkout", "GET /payments/status/:sessionId",
    ]) {
      expect(served).toContain(route);
    }
  });

  it("routes the dashboard to its RPC", async () => {
    rpcResult = { data: { connections: 3 }, error: null };
    await expect(apiGet("/dashboard")).resolves.toEqual({ connections: 3 });
    expect(calls.rpc).toEqual([["digicon_dashboard", undefined]]);
  });

  it("maps the public connect form onto the RPC's parameters", async () => {
    rpcResult = { data: { ok: true, owner_name: "Ana" }, error: null };
    await apiPost("/public/cards/ana-reyes/connect", { name: "Maria", email: "m@x.ph", met_at: "Expo" });
    expect(calls.rpc[0]).toEqual([
      "connect_from_public_card",
      {
        p_slug: "ana-reyes", p_name: "Maria", p_email: "m@x.ph", p_phone: "", p_company: "",
        p_position: "", p_met_at: "Expo", p_message: "",
      },
    ]);
  });

  it("decodes URL params before calling the RPC", async () => {
    rpcResult = { data: {}, error: null };
    await apiPatch("/admin/users/abc%2Fdef/plan", { plan: "pro" });
    expect(calls.rpc[0]).toEqual(["digicon_admin_set_plan", { p_user_id: "abc/def", p_plan: "pro" }]);
  });

  it("turns a DC402 from Postgres into ApiError 402 with the server's message", async () => {
    rpcResult = { data: null, error: { code: "DC402", message: "Upgrade required to use: analytics" } };
    const err = await apiGet("/analytics").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as InstanceType<typeof ApiError>).status).toBe(402);
    expect((err as Error).message).toBe("Upgrade required to use: analytics");
  });

  it("sends checkout to the stripe-checkout Edge Function", async () => {
    await apiPost("/payments/checkout", { plan_id: "pro_monthly", origin_url: "https://x" });
    expect(calls.functions).toEqual([["stripe-checkout", { plan_id: "pro_monthly", origin_url: "https://x" }]]);
  });

  it("rejects an unknown path with a 404 instead of silently succeeding", async () => {
    const err = await apiGet("/status").catch((e: unknown) => e);
    expect((err as InstanceType<typeof ApiError>).status).toBe(404);
  });

  it("honours timeoutMs", async () => {
    rpcDelayMs = 50;
    const err = await apiGet("/dashboard", { timeoutMs: 5 }).catch((e: unknown) => e);
    expect((err as Error).name).toBe("TimeoutError");
  });
});
