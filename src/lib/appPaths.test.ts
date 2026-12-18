import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { APP_SECTIONS, isAppPath, stripBase } from "./appPaths";

describe("isAppPath", () => {
  it("matches signed-in app pages", () => {
    for (const p of ["/dashboard", "/cards/new", "/payment/success", "/checkout", "/settings", "/notifications", "/admin", "/landing-pwa"])
      expect(isAppPath(p), p).toBe(true);
  });
  it("does not match public pages, public cards or look-alikes", () => {
    for (const p of ["/", "/blog", "/pricing", "/c/dashboard", "/c/admin", "/dashboardx", "/onboarding", "/support"])
      expect(isAppPath(p), p).toBe(false);
  });
  it("strips the deploy base (GitHub Pages mirror)", () => {
    expect(stripBase("/digicon/settings", "/digicon/")).toBe("/settings");
    expect(stripBase("/settings", "/")).toBe("/settings");
  });
});

describe("pre-paint script", () => {
  it("index.html uses exactly the same app sections", () => {
    const html = readFileSync("index.html", "utf8");
    const m = /var sections = "([^"]+)"/.exec(html);
    expect(m, "index.html must declare var sections").toBeTruthy();
    expect(m![1].split("|")).toEqual([...APP_SECTIONS]);
  });
});
