import { describe, expect, it } from "vitest";
// The worked examples below (0.778 scanned, 0.591 typed, recency halving) are
// also asserted against the SQL port in supabase/tests/05_relationship_strength.sql.
import {
  AUTHORITY_WEIGHT,
  STAGE_PROBABILITY,
  explainStrength,
  formatCurrencyTotals,
  medianOpportunityValue,
  networkTotals,
  relationshipValue,
  strength,
  type ValueInputs,
} from "@/lib/relationshipValue";

const NOW = new Date("2026-12-18T02:00:00Z");
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000).toISOString();

const base: ValueInputs = {
  status: "New",
  opportunity_value: 0,
  currency: "PHP",
  decision_role: "",
  source: "manual",
  last_interaction: daysAgo(0),
  interactions_90d: 1,
  two_way_90d: 0,
  email: "a@b.co",
  phone: "0917",
  company: "Acme",
  position: "CEO",
  met_at: "Expo",
  interest: "",
  notes: "",
};

describe("strength", () => {
  it("rewards a contact scanned in person today", () => {
    const s = strength({ ...base, source: "card_scan", two_way_90d: 1 }, NOW);
    expect(s.value).toBeCloseTo(0.778, 2);
    expect(s.recency).toBe(1);
    expect(s.reciprocity).toBe(1);
  });

  it("scores a typed-in contact lower until there is evidence of reciprocity", () => {
    expect(strength(base, NOW).value).toBeCloseTo(0.591, 2);
  });

  it("halves recency every 30 days", () => {
    expect(strength({ ...base, last_interaction: daysAgo(30) }, NOW).recency).toBeCloseTo(0.5, 5);
    expect(strength({ ...base, last_interaction: daysAgo(60) }, NOW).recency).toBeCloseTo(0.25, 5);
  });

  it("saturates frequency", () => {
    expect(strength({ ...base, interactions_90d: 3 }, NOW).frequency).toBeCloseTo(0.632, 3);
    expect(strength({ ...base, interactions_90d: 50 }, NOW).frequency).toBeLessThanOrEqual(1);
  });

  it("stays within [0, 1] for missing or odd data", () => {
    const s = strength(
      { ...base, last_interaction: null, interactions_90d: -4, two_way_90d: 9, email: "", phone: "", company: "", position: "", met_at: "" },
      NOW,
    );
    expect(s.value).toBeGreaterThanOrEqual(0);
    expect(s.value).toBeLessThanOrEqual(1);
    expect(s.recency).toBe(0);
  });

  it("explains itself in one sentence", () => {
    const text = explainStrength(strength({ ...base, source: "qr_scan", two_way_90d: 1 }, NOW), { ...base, source: "qr_scan" }, NOW);
    expect(text).toMatch(/last contact today/);
    expect(text).toMatch(/they shared their details/);
    expect(text).toMatch(/5 of 7 details/);
  });
});

describe("relationshipValue", () => {
  it("risk-adjusts face value by stage and strength", () => {
    const v = relationshipValue({ ...base, status: "Opportunity", opportunity_value: 100_000 }, { now: NOW });
    expect(v.faceValue).toBeCloseTo(100_000 * 0.5 * v.strength.value, 2);
  });

  it("keeps potential at or above face value", () => {
    for (const status of Object.keys(STAGE_PROBABILITY)) {
      for (const decision_role of Object.keys(AUTHORITY_WEIGHT)) {
        const v = relationshipValue({ ...base, status, decision_role, opportunity_value: 50_000 }, { now: NOW, medianValue: 0 });
        expect(v.potentialValue).toBeGreaterThanOrEqual(v.faceValue);
      }
    }
  });

  it("gives decision-makers more upside than gatekeepers", () => {
    const dm = relationshipValue({ ...base, opportunity_value: 10_000, decision_role: "Decision-maker" }, { now: NOW });
    const gk = relationshipValue({ ...base, opportunity_value: 10_000, decision_role: "Gatekeeper" }, { now: NOW });
    expect(dm.potentialValue).toBeGreaterThan(gk.potentialValue);
  });

  it("values introductions even without a stated deal", () => {
    const v = relationshipValue(base, { now: NOW, medianValue: 40_000 });
    expect(v.faceValue).toBe(0);
    expect(v.introductionValue).toBeCloseTo(0.25 * 40_000 * 0.5 * v.strength.value, 2);
    expect(v.potentialValue).toBe(v.introductionValue);
  });

  it("treats unknown statuses as New and health as strength × 100", () => {
    const v = relationshipValue({ ...base, status: "Weird" }, { now: NOW });
    expect(v.stageProbability).toBe(STAGE_PROBABILITY.New);
    expect(v.health).toBe(Math.round(v.strength.value * 100));
  });
});

describe("network helpers", () => {
  it("takes the median of non-zero values in one currency", () => {
    const rows = [
      { opportunity_value: 0, currency: "PHP" },
      { opportunity_value: 10, currency: "PHP" },
      { opportunity_value: 30, currency: "PHP" },
      { opportunity_value: 20, currency: "PHP" },
      { opportunity_value: 999, currency: "USD" },
    ];
    expect(medianOpportunityValue(rows, "PHP")).toBe(20);
    expect(medianOpportunityValue(rows, "USD")).toBe(999);
    expect(medianOpportunityValue(rows, "EUR")).toBe(0);
  });

  it("totals per currency", () => {
    const totals = networkTotals(
      [
        { ...base, opportunity_value: 1000, status: "Customer" },
        { ...base, opportunity_value: 50, currency: "USD", status: "Active" },
      ],
      NOW,
    );
    expect(totals.map((t) => t.currency).sort()).toEqual(["PHP", "USD"]);
    expect(totals.every((t) => t.potential >= t.face)).toBe(true);
  });
});

describe("formatCurrencyTotals", () => {
  it("lists each currency, largest first, without converting", () => {
    const text = formatCurrencyTotals({ USD: 2000, PHP: 150000, EUR: 0 });
    expect(text.startsWith("₱150,000")).toBe(true);
    expect(text).toContain(" + ");
    expect(text).toContain("2,000");
    expect(text).not.toContain("€");
  });

  it("falls back to the old plain sum when the server sends no breakdown", () => {
    expect(formatCurrencyTotals(undefined, 1234.4)).toBe("1,234");
    expect(formatCurrencyTotals({}, 99)).toBe("₱0");
  });
});
