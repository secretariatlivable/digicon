import { describe, expect, it } from "vitest";
import {
  cardFromRow,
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
  it("maps the admin role and unknown plans", () => {
    const user = userFromProfile({
      id: "u", email: "a@b.c", full_name: "A", role: "admin", plan: "growth", title: null,
      company_name: "Co", phone: null, avatar_url: null, networking_goal: null, onboarded: null,
    });
    expect(user).toMatchObject({ role: "super_admin", plan: "free", company: "Co", onboarded: false });
  });

  it("only writes the profile fields that were sent, and never plan or role", () => {
    expect(profileUpdateFromPatch({ name: "New", company: "" })).toEqual({ full_name: "New", company_name: "" });
    expect(profileUpdateFromPatch({ plan: "pro", role: "super_admin" } as never)).toEqual({});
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
