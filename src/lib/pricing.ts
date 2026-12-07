import type { PlanOption } from "@/types";

export type { PlanOption };

/** "$11 / month" — no decimals when the amount is whole. */
export function formatPlanPrice(p: PlanOption): string {
  const amount = Number.isInteger(p.amount) ? String(p.amount) : p.amount.toFixed(2);
  return `$${amount} / ${p.period}`;
}
