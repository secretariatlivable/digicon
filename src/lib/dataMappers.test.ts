import { describe, expect, it } from "vitest";
import {
  cardFromRow,
  cleanProfileLinks,
  effectivePlan,
  errorMessage,
  friendlyPgMessage,
  safeHref,
  isValidUrl,
  normalizeUrl,
  cardRowFromInput,
  matchPath,
  profileUpdateFromPatch,
  relationshipWrite,
  searchTerm,
  statusForPgCode,
  userFromProfile,
} from "@/lib/dataMappers";
import type { CardInput } from "@/types";

const card: CardInput = {
  label: "Primary", template: "sales", orientation: "landscape", accent: "#ff0000",
  name: "Ana Reyes", title: "Founder", company: "Reyes Foods", bio: "", phone: "+63917",
  email: "ana@reyes.ph", website: "https://reyes.ph", location: "Cebu", avatar_url: "a.png",
  logo_url: "l.png", services: ["Catering"], socials: [{ label: "LinkedIn", url: "https://li" }],
  booking_url: "https://cal", published: false,
};

describe("matchPath", () => {
  it("extracts params and rejects other shapes", () => {
    expect(matchPath("/cards/:id", "/cards/42")).toEqual({ id: "42" });
    expect(matchPath("/cards/:id", "/cards/42/export")).toBeNull();
    expect(matchPath("/cards/:id/export", "/cards/42/export")).toEqual({ id: "42" });
    expect(matchPath("/cards", "/relationships")).toBeNull();
  });
});

describe("statusForPgCode", () => {
  it("keeps the HTTP statuses pages branch on", () => {
    expect(statusForPgCode("DC402")).toBe(402);
    expect(statusForPgCode("DC404")).toBe(404);
    expect(statusForPgCode("PGRST116")).toBe(404);
    expect(statusForPgCode("42501")).toBe(403);
    expect(statusForPgCode("23514")).toBe(422);
    expect(statusForPgCode(undefined)).toBe(500);
  });
});

describe("cards", () => {
  it("round-trips the API card through the business_cards columns", () => {
    const row = cardRowFromInput(card);
    expect(row).toMatchObject({ full_name: "Ana Reyes", job_title: "Founder", address: "Cebu",
      photo_url: "a.png", accent_color: "#ff0000", is_active: false });
    const back = cardFromRow({ ...row, id: "c1", slug: "ana-reyes-primary", views: 7 });
    expect(back).toEqual({ ...card, id: "c1", slug: "ana-reyes-primary", views: 7 });
  });

  it("fills defaults for legacy rows", () => {
    const legacy = cardFromRow({
      id: "c2", slug: null, views: null, label: null, template: null, orientation: null, accent_color: "",
      full_name: "Old", job_title: null, company: null, bio: null, phone: null, email: null, website: null,
      address: null, photo_url: null, logo_url: null, services: null, socials: null, booking_url: null,
      is_active: null,
    });
    expect(legacy).toMatchObject({ accent: "#22d3ee", orientation: "portrait", services: [], socials: [], published: true });
  });
});

describe("users", () => {
  it("maps the admin role (admins are always Pro)", () => {
    const user = userFromProfile({
      id: "u", email: "a@b.c", full_name: "A", role: "admin", plan: "growth", title: null,
      company_name: "Co", phone: null, avatar_url: null, networking_goal: null, onboarded: null,
    });
    expect(user).toMatchObject({ role: "super_admin", plan: "pro", company: "Co", onboarded: false });
  });

  it("only writes the profile fields that were sent, and never plan or role", () => {
    expect(profileUpdateFromPatch({ name: "New", company: "" })).toEqual({ full_name: "New", company_name: "" });
    expect(profileUpdateFromPatch({ plan: "pro", role: "super_admin" } as never)).toEqual({});
  });
});

describe("user preferences (language, theme, notifications)", () => {
  const base = {
    id: "u", email: "a@b.c", full_name: "A", role: "owner", plan: "free", title: null,
    company_name: null, phone: null, avatar_url: null, networking_goal: null, onboarded: true,
  };

  it("reads language, theme and notification preferences, with safe defaults", () => {
    expect(userFromProfile({ ...base, language: "fil", theme: "light", notification_prefs: { followups: false } }))
      .toMatchObject({ language: "fil", theme: "light", notification_prefs: { followups: false } });
    expect(userFromProfile({ ...base, language: "tl-XX", theme: "neon", notification_prefs: null }))
      .toMatchObject({ language: "en", theme: "system", notification_prefs: {} });
  });

  it("writes language, theme and notification preferences when sent", () => {
    expect(profileUpdateFromPatch({ language: "fil", theme: "dark", notification_prefs: { connections: false } }))
      .toEqual({ language: "fil", theme: "dark", notification_prefs: { connections: false } });
  });

  it("drops unknown language and theme values and non-boolean preferences", () => {
    expect(profileUpdateFromPatch({ language: "xx", theme: "neon" } as never)).toEqual({});
    expect(profileUpdateFromPatch({ notification_prefs: { connections: "no", billing: false } } as never))
      .toEqual({ notification_prefs: {} });
  });
});

describe("relationships", () => {
  it("drops server-owned fields from writes", () => {
    const write = relationshipWrite({ name: "Ana", source: "public_card", user_id: "x", id: "y" } as never);
    expect(write).toEqual({ name: "Ana" });
  });
});

describe("searchTerm", () => {
  it("cannot break out of the PostgREST or() filter", () => {
    expect(searchTerm("ana),user_id.eq.(x")).toBe("ana user_id.eq. x");
    expect(searchTerm("  50%*off  ")).toBe("50 off");
  });
});

describe("profile links", () => {
  it("maps website and socials both ways", () => {
    const user = userFromProfile({
      id: "u", email: "a@b.c", full_name: "A", role: "owner", plan: "free", title: "", company_name: "",
      phone: "", avatar_url: "", networking_goal: "", onboarded: true,
      website: "https://a.ph", socials: [{ label: "LinkedIn", url: "https://li/a" }],
    });
    expect(user).toMatchObject({ website: "https://a.ph", socials: [{ label: "LinkedIn", url: "https://li/a" }] });
    expect(profileUpdateFromPatch({ website: "https://a.ph", socials: user.socials })).toEqual({
      website: "https://a.ph",
      socials: [{ label: "LinkedIn", url: "https://li/a" }],
    });
  });

  it("adds https:// to bare addresses and leaves other schemes for validation", () => {
    expect(normalizeUrl(" linkedin.com/in/alvin ")).toBe("https://linkedin.com/in/alvin");
    expect(normalizeUrl("http://example.com")).toBe("http://example.com");
    expect(normalizeUrl("localhost:3000/x")).toBe("https://localhost:3000/x");
    expect(normalizeUrl("javascript:alert(1)")).toBe("javascript:alert(1)");
    expect(normalizeUrl("   ")).toBe("");
  });

  it("cleans the form: drops empty rows, normalizes, and explains problems", () => {
    const ok = cleanProfileLinks("asilvainnovations.com", [
      { label: "GitHub", url: "github.com/alvin" },
      { label: "", url: "" },
    ]);
    expect(ok).toEqual({
      website: "https://asilvainnovations.com",
      socials: [{ label: "GitHub", url: "https://github.com/alvin" }],
      problem: null,
    });
    expect(cleanProfileLinks("javascript:alert(1)", []).problem).toMatch(/Website/);
    expect(cleanProfileLinks("", [{ label: "", url: "x.com/a" }]).problem).toMatch(/name/);
    expect(cleanProfileLinks("", [{ label: "Evil", url: "data:text/html,hi" }]).problem).toMatch(/Evil/);
    const eleven = Array.from({ length: 11 }, (_, i) => ({ label: `L${i}`, url: `https://x.com/${i}` }));
    expect(cleanProfileLinks("", eleven).problem).toMatch(/up to 10/);
  });

  it("agrees with the database rule on what a valid URL is", () => {
    expect(isValidUrl("https://a.ph/x?y=1")).toBe(true);
    expect(isValidUrl("https://")).toBe(false);
    expect(isValidUrl("https://a b.ph")).toBe(false);
    expect(isValidUrl("ftp://a.ph")).toBe(false);
  });
});

describe("plan in force", () => {
  const now = Date.parse("2026-12-15T00:00:00Z");
  it("lapses a paid plan after its term, keeps open-ended grants", () => {
    expect(effectivePlan("pro", "2027-01-15T00:00:00Z", now)).toBe("pro");
    expect(effectivePlan("pro", "2026-12-01T00:00:00Z", now)).toBe("free");
    expect(effectivePlan("pro", null, now)).toBe("pro");
    expect(effectivePlan("growth", null, now)).toBe("free");
  });
});

describe("error messages", () => {
  it("names the field to fix for a check violation", () => {
    expect(friendlyPgMessage({
      code: "23514",
      message: 'new row for relation "profiles" violates check constraint "profiles_website_check"',
    })).toMatch(/Website must be a web address/);
  });

  it("says the database needs its migration when a column or table is missing", () => {
    for (const code of ["PGRST204", "42703", "PGRST205", "42P01", "PGRST202"]) {
      expect(statusForPgCode(code)).toBe(503);
      expect(friendlyPgMessage({ code, message: "x" })).toMatch(/supabase db push/);
    }
  });

  it("shows the reason for 4xx and 503, a fallback for other 5xx", () => {
    expect(errorMessage({ status: 422, message: "Too long" }, "fallback")).toBe("Too long");
    expect(errorMessage({ status: 503, message: "Run the migration" }, "fallback")).toBe("Run the migration");
    expect(errorMessage({ status: 500, message: "stack trace" }, "fallback")).toBe("fallback");
    expect(errorMessage(new Error("Add the name"), "fallback")).toBe("Add the name");
  });
});

describe("safeHref", () => {
  it("only lets http(s) links become clickable", () => {
    expect(safeHref("https://linkedin.com/in/a")).toBe("https://linkedin.com/in/a");
    expect(safeHref("javascript:alert(1)")).toBeUndefined();
    expect(safeHref(" data:text/html,hi")).toBeUndefined();
    expect(safeHref("")).toBeUndefined();
  });
});

describe("super admin plan", () => {
  it("an admin is always Pro in the app, with no end date shown", () => {
    const admin = userFromProfile({
      id: "a", email: "alvin.silva@asilvainnovations.com", full_name: "Alvin Silva", role: "admin", plan: "free",
      title: "", company_name: "", phone: "", avatar_url: "", networking_goal: "", onboarded: true,
      plan_expires_at: "2020-01-01T00:00:00Z",
    });
    expect(admin).toMatchObject({ role: "super_admin", plan: "pro", plan_expires_at: null });
    expect(effectivePlan("free", null, Date.now(), false)).toBe("free");
  });
});
