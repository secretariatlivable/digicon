import type { PlanOption } from "@/types";
import { STARTUP_MAX_CARDS } from "@/lib/entitlements";

export type { PlanOption };

/** "$11 / month" — no decimals when the amount is whole. */
export function formatPlanPrice(p: PlanOption): string {
  const amount = Number.isInteger(p.amount) ? String(p.amount) : p.amount.toFixed(2);
  return `$${amount} / ${p.period}`;
}

/** What a paid plan adds. Shared by the Pricing page and the checkout screen so they never drift. */
export const PAID_FEATURES = [
  "Everything in Free",
  `More than ${STARTUP_MAX_CARDS} cards, with no cap`,
  "Analytics",
  "Contact card export (vCard and QR)",
  "Landing page and installable app",
  "Relationship Workspace pipeline",
] as const;
