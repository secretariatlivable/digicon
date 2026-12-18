import { describe, expect, it } from "vitest";
import { translate, type Language, type Translate } from "./i18n";
import { notificationText } from "./notificationText";
import type { AppNotification } from "@/types";

const tFor = (lang: Language): Translate => (key, vars) => translate(key, lang, vars);

const make = (over: Partial<AppNotification>): AppNotification => ({
  id: "n1",
  kind: "generic",
  category: "account",
  data: {},
  title: null,
  body: null,
  link: "",
  read_at: null,
  created_at: "2026-12-18T00:00:00Z",
  ...over,
});

const text = (n: AppNotification, lang: Language = "en") => notificationText(n, tFor(lang), lang);

describe("notificationText", () => {
  it("renders connection.new with name and company", () => {
    const out = text(make({ kind: "connection.new", category: "connections", data: { name: "Maria Santos", company: "Acme Foods" } }));
    expect(out.title).toBe("Maria Santos connected with you");
    expect(out.body).toContain("Acme Foods");
    expect(out.icon).toBe("connection");
  });

  it("prefers the visitor's message over the company in connection.new", () => {
    const out = text(make({ kind: "connection.new", category: "connections", data: { name: "Maria", company: "Acme", message: "Great meeting you!" } }));
    expect(out.body).toBe("Great meeting you!");
  });

  it("followups.due pluralises (1 vs 3)", () => {
    expect(text(make({ kind: "followups.due", category: "followups", data: { count: 1 } })).title).toBe("You have 1 follow-up due today");
    expect(text(make({ kind: "followups.due", category: "followups", data: { count: 3 } })).title).toBe("You have 3 follow-ups due today");
  });

  it("billing.expiring formats the date in en-PH and fil-PH", () => {
    const n = make({ kind: "billing.activated", category: "billing", data: { plan: "pro", expires_at: "2027-01-18T03:00:00Z" } });
    expect(text(n, "en").body).toContain("Jan 18, 2027");
    expect(text(n, "fil").body).toContain("Ene 18, 2027");
    expect(text(make({ kind: "billing.expiring", category: "billing", data: { plan: "pro", days: 1 } })).title).toBe("Your Pro plan ends tomorrow");
    expect(text(make({ kind: "billing.expiring", category: "billing", data: { plan: "pro", days: 7 } })).title).toBe("Your Pro plan ends in 7 days");
  });

  it("renders Filipino when the reader chose Filipino", () => {
    const out = text(make({ kind: "connection.new", category: "connections", data: { name: "Maria" } }), "fil");
    expect(out.title).toBe("Nakipag-connect sa iyo si Maria");
  });

  it("announcement uses the stored title and body as written", () => {
    const out = text(make({ kind: "announcement", category: "announcements", title: "Wallet passes", body: "Now on Pro." }), "fil");
    expect(out).toMatchObject({ title: "Wallet passes", body: "Now on Pro.", icon: "announcement" });
  });

  it("unknown kind falls back to generic text", () => {
    const out = text(make({ kind: "something.from.the.future", category: "account" }));
    expect(out.title).toBe("You have a new update");
    expect(out.icon).toBe("generic");
  });

  it("missing data fields never print \"undefined\" or raw placeholders", () => {
    for (const kind of ["connection.new", "connection.nudge", "followups.due", "followups.overdue", "billing.activated",
      "billing.expiring", "billing.expired", "billing.changed", "account.welcome", "blog.published", "admin.signup", "admin.paid"]) {
      const out = text(make({ kind, data: {} }));
      expect(`${out.title} ${out.body}`, kind).not.toMatch(/undefined|null|NaN|\{\w+\}/);
    }
  });
});
