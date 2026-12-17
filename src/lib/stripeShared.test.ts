// Tests for supabase/functions/_shared/stripe.ts, the Deno-free core of the
// Stripe Edge Functions (ported from the old backend/tests/test_payments.py).
import { describe, expect, it } from "vitest";
import {
  checkoutSessionParams,
  corsHeaders,
  DEFAULT_APP_ORIGIN,
  hmacSha256Hex,
  isPng,
  jsonResponse,
  oauthClientId,
  parseOrigins,
  publicAppUrl,
  publicCardUrl,
  resolveAllowedOrigins,
  returnBase,
  stripeForm,
  verifyStripeSignature,
} from "../../supabase/functions/_shared/stripe";

const ALLOWED = parseOrigins("https://digicon.asilvainnovations.com, https://user.github.io/ ,*");

describe("parseOrigins", () => {
  it("normalises and drops wildcards", () => {
    expect(ALLOWED).toEqual(["https://digicon.asilvainnovations.com", "https://user.github.io"]);
  });
});

describe("returnBase", () => {
  it("accepts an allowed origin and keeps the deploy base path", () => {
    expect(returnBase("https://digicon.asilvainnovations.com/", ALLOWED)).toBe("https://digicon.asilvainnovations.com");
    expect(returnBase("https://user.github.io/digicon/", ALLOWED)).toBe("https://user.github.io/digicon");
  });

  it.each([
    "https://evil.example.com/",
    "https://digicon.asilvainnovations.com.evil.com/",
    "javascript:alert(1)",
    "https://user@digicon.asilvainnovations.com/",
    "https://digicon.asilvainnovations.com/?next=evil",
    "https://digicon.asilvainnovations.com/#x",
    "https://user.github.io/digicon/../evil",
    "not a url",
  ])("rejects %s", (url) => {
    expect(returnBase(url, ALLOWED)).toBeNull();
  });
});

describe("checkout session", () => {
  it("charges the server price in cents and returns to DigiCon", () => {
    const form = stripeForm(
      checkoutSessionParams({ id: "pro_monthly", label: "DigiCon Pro — Monthly", amount: "11.00", currency: "usd" },
        "https://user.github.io/digicon", "user-1"),
    );
    const params = new URLSearchParams(form);
    expect(params.get("mode")).toBe("payment");
    expect(params.get("line_items[0][price_data][unit_amount]")).toBe("1100");
    expect(params.get("metadata[plan_id]")).toBe("pro_monthly");
    expect(params.get("metadata[user_id]")).toBe("user-1");
    expect(params.get("success_url")).toBe(
      "https://user.github.io/digicon/payment/success?session_id={CHECKOUT_SESSION_ID}");
  });
});

describe("verifyStripeSignature", () => {
  const secret = "whsec_test";
  const payload = '{"type":"checkout.session.completed"}';
  const now = 1_765_800_000;

  it("accepts a valid, fresh signature", async () => {
    const sig = await hmacSha256Hex(secret, `${now}.${payload}`);
    expect(await verifyStripeSignature(payload, `t=${now},v1=${sig}`, secret, now + 10)).toBe(true);
  });

  it("rejects a tampered body, a wrong secret, a stale timestamp and a missing header", async () => {
    const sig = await hmacSha256Hex(secret, `${now}.${payload}`);
    expect(await verifyStripeSignature(payload + " ", `t=${now},v1=${sig}`, secret, now)).toBe(false);
    expect(await verifyStripeSignature(payload, `t=${now},v1=${sig}`, "whsec_other", now)).toBe(false);
    expect(await verifyStripeSignature(payload, `t=${now},v1=${sig}`, secret, now + 301)).toBe(false);
    expect(await verifyStripeSignature(payload, null, secret, now)).toBe(false);
    expect(await verifyStripeSignature(payload, `t=${now}`, secret, now)).toBe(false);
  });
});

describe("oauthClientId", () => {
  const token = (claims: object) =>
    `Bearer h.${btoa(JSON.stringify(claims)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")}.s`;

  it("finds the client on an OAuth-issued token", () => {
    expect(oauthClientId(token({ sub: "u", client_id: "partner-app" }))).toBe("partner-app");
  });

  it("is null for the person's own session and for junk", () => {
    expect(oauthClientId(token({ sub: "u", role: "authenticated" }))).toBeNull();
    expect(oauthClientId("Bearer not-a-jwt")).toBeNull();
    expect(oauthClientId("")).toBeNull();
  });
});

describe("app origin defaults", () => {
  it("is the live site, never the unowned digicon.cards", () => {
    expect(DEFAULT_APP_ORIGIN).toBe("https://digicon.asilvainnovations.com");
  });

  it("resolveAllowedOrigins takes the first setting with an origin, else the live site", () => {
    expect(resolveAllowedOrigins("https://a.example/", "https://b.example")).toEqual(["https://a.example"]);
    expect(resolveAllowedOrigins(undefined, "https://b.example")).toEqual(["https://b.example"]);
    expect(resolveAllowedOrigins("", " * ", "https://c.example")).toEqual(["https://c.example"]);
    expect(resolveAllowedOrigins(undefined, null, "")).toEqual([DEFAULT_APP_ORIGIN]);
  });

  it("publicAppUrl prefers PUBLIC_APP_URL, trimmed and without trailing slashes", () => {
    expect(publicAppUrl("  https://user.github.io/digicon/ ", ["https://x.example"])).toBe(
      "https://user.github.io/digicon");
  });

  it("publicAppUrl falls back to the first allowed origin, then the live site", () => {
    expect(publicAppUrl(undefined, ["https://x.example", "https://y.example"])).toBe("https://x.example");
    expect(publicAppUrl("   ", [])).toBe(DEFAULT_APP_ORIGIN);
  });

  it("corsHeaders never answers with an empty allow-origin", () => {
    expect(corsHeaders("https://evil.example", [])["Access-Control-Allow-Origin"]).toBe(DEFAULT_APP_ORIGIN);
    expect(corsHeaders("https://evil.example", ALLOWED)["Access-Control-Allow-Origin"]).toBe(ALLOWED[0]);
    expect(corsHeaders("https://user.github.io", ALLOWED)["Access-Control-Allow-Origin"]).toBe("https://user.github.io");
  });
});

describe("publicCardUrl", () => {
  const id = "3f2a1b4c-5d6e-4f70-8a9b-0c1d2e3f4a5b";

  it("links by slug, which is what /c/:slug resolves", () => {
    expect(publicCardUrl("https://digicon.asilvainnovations.com/", { id, slug: "maria-santos" })).toBe(
      "https://digicon.asilvainnovations.com/c/maria-santos");
  });

  it("encodes the slug and falls back to the id only without one", () => {
    expect(publicCardUrl("https://a.example", { id, slug: "a b/c" })).toBe("https://a.example/c/a%20b%2Fc");
    expect(publicCardUrl("https://a.example", { id, slug: null })).toBe(`https://a.example/c/${id}`);
    expect(publicCardUrl("https://a.example", { id, slug: "  " })).toBe(`https://a.example/c/${id}`);
  });
});

describe("jsonResponse", () => {
  it("is never cached and keeps extra headers", async () => {
    const response = jsonResponse({ detail: "Method not allowed" }, 405, { Allow: "POST" });
    expect(response.status).toBe(405);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(response.headers.get("Allow")).toBe("POST");
    expect(response.headers.get("Content-Type")).toBe("application/json");
    expect(await response.json()).toEqual({ detail: "Method not allowed" });
  });
});

describe("isPng", () => {
  it("accepts the PNG signature and rejects an SPA's index.html", () => {
    expect(isPng(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]))).toBe(true);
    expect(isPng(new TextEncoder().encode("<!doctype html><html></html>"))).toBe(false);
    expect(isPng(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBe(false);
  });
});
