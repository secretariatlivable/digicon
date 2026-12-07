// @vitest-environment node
import { describe, expect, it } from "vitest";
import { guardDecision, toAccountState, type MeResponse } from "@/lib/account";

const base: MeResponse = {
  id: "u1",
  email: "a@b.co",
  name: "A",
  role: "user",
  plan: "free",
  title: "",
  company: "",
  phone: "",
  avatar_url: "",
  networking_goal: "",
  onboarded: true,
};

describe("toAccountState", () => {
  it("maps pro to growth and paid", () => {
    const s = toAccountState({ ...base, plan: "pro" });
    expect(s.plan).toBe("growth");
    expect(s.isPaid).toBe(true);
    expect(s.isActiveSubscription).toBe(true);
    expect(s.user?.plan).toBe("pro");
  });

  it("maps business to enterprise", () => {
    const s = toAccountState({ ...base, plan: "business" });
    expect(s.plan).toBe("enterprise");
    expect(s.isPaid).toBe(true);
  });

  it("maps free to startup unpaid", () => {
    const s = toAccountState(base);
    expect(s.plan).toBe("startup");
    expect(s.isPaid).toBe(false);
    expect(s.isActiveSubscription).toBe(false);
    expect(s.user?.onboarded).toBe(true);
  });

  it("null is signed-out and never paid or admin", () => {
    expect(toAccountState(null)).toEqual({
      user: null,
      plan: "startup",
      isPaid: false,
      isActiveSubscription: false,
      isAdmin: false,
    });
  });

  it('super_admin role is admin; "admin" string is not', () => {
    expect(toAccountState({ ...base, role: "super_admin" }).isAdmin).toBe(true);
    const s = toAccountState({ ...base, role: "admin" });
    expect(s.isAdmin).toBe(false);
    expect(s.user?.role).toBe("user");
  });
});

describe("guardDecision", () => {
  const ok = { loading: false, hasSession: true, hasUser: true, accountError: false };

  it("session without user and accountError is degraded, not a redirect", () => {
    expect(
      guardDecision({ loading: false, hasSession: true, hasUser: false, accountError: true }),
    ).toBe("degraded");
  });
  it("no session goes to login", () => {
    expect(
      guardDecision({ loading: false, hasSession: false, hasUser: false, accountError: false }),
    ).toBe("login");
  });
  it("loading wins", () => {
    expect(guardDecision({ ...ok, loading: true })).toBe("loading");
  });
  it("session and user is allowed", () => {
    expect(guardDecision(ok)).toBe("allow");
  });
  it("adminOnly with a non-admin is forbidden; admin is allowed", () => {
    expect(guardDecision({ ...ok, adminOnly: true, isAdmin: false })).toBe("forbidden");
    expect(guardDecision({ ...ok, adminOnly: true, isAdmin: true })).toBe("allow");
  });
  it("not onboarded redirects to onboarding before the admin check", () => {
    expect(guardDecision({ ...ok, needsOnboarding: true, adminOnly: true })).toBe("onboarding");
  });
});
