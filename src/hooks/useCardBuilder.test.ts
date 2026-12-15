import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase", () => ({ supabase: {} }));
const { cardLinkProblem } = await import("@/hooks/useCardBuilder");
const { ONBOARDING_GOALS, nameProblem } = await import("@/pages/Onboarding");

describe("cardLinkProblem", () => {
  it("accepts web links and explains bad ones before saving", () => {
    expect(cardLinkProblem({ website: "https://a.ph", booking_url: "", socials: [] })).toBeNull();
    expect(cardLinkProblem({ website: "javascript:x", booking_url: "", socials: [] })).toMatch(/Card website/);
    expect(cardLinkProblem({ website: "", booking_url: "ftp://a", socials: [] })).toMatch(/Booking/);
    expect(cardLinkProblem({ website: "", booking_url: "", socials: [{ label: "X", url: "javascript:x" }] })).toMatch(/X link/);
  });
});

describe("onboarding", () => {
  it("needs only a name", () => {
    expect(nameProblem("Al")).toBeNull();
    expect(nameProblem(" A ")).toMatch(/at least 2/);
  });

  it("maps every goal to a real card template", () => {
    const templates = ["founder", "sales", "recruitment", "company", "event", "services"];
    for (const { template } of ONBOARDING_GOALS) expect(templates).toContain(template);
  });
});
