// @vitest-environment node
import { describe, expect, it } from "vitest";
import { formatPlanPrice } from "@/lib/pricing";

describe("formatPlanPrice", () => {
  it("drops decimals for whole amounts", () => {
    expect(formatPlanPrice({ id: "a", label: "A", amount: 11, period: "month" })).toBe("$11 / month");
    expect(formatPlanPrice({ id: "b", label: "B", amount: 111, period: "year" })).toBe("$111 / year");
  });
  it("keeps two decimals for fractional amounts", () => {
    expect(formatPlanPrice({ id: "c", label: "C", amount: 9.5, period: "month" })).toBe("$9.50 / month");
  });
});
