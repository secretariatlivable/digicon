import { describe, expect, it } from "vitest";
import { loginPath, safeReturnTo } from "@/lib/returnTo";

describe("loginPath", () => {
  it("carries the page (and its query) to the login screen", () => {
    expect(loginPath("/billing", "")).toBe("/login?returnTo=%2Fbilling");
    expect(loginPath("/contacts", "?q=ana&tag=cebu")).toBe("/login?returnTo=%2Fcontacts%3Fq%3Dana%26tag%3Dcebu");
  });

  it("does not loop back to an auth page", () => {
    expect(loginPath("/login", "")).toBe("/login");
    expect(loginPath("/", "")).toBe("/login");
  });
});

describe("safeReturnTo", () => {
  it("accepts in-app paths", () => {
    expect(safeReturnTo("/billing")).toBe("/billing");
    expect(safeReturnTo("/contacts?q=ana")).toBe("/contacts?q=ana");
  });

  it.each([null, "", "https://evil.example", "//evil.example", "/\\evil.example", "/%5Cevil.example", "javascript:alert(1)", "/login", "/signup?x=1"])(
    "falls back to the dashboard for %s",
    (value) => {
      expect(safeReturnTo(value)).toBe("/dashboard");
    },
  );
});
