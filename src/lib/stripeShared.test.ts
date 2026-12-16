// Tests for supabase/functions/_shared/stripe.ts, the Deno-free core of the
// Stripe Edge Functions (ported from the old backend/tests/test_payments.py).
import { describe, expect, it } from "vitest";
import {
  checkoutSessionParams,
  hmacSha256Hex,
  oauthClientId,
  parseOrigins,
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
