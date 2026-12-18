// The Relationship Value Model: Strength, face value and potential value.
//
// One implementation, used by the add-connection preview, the network list and
// the relationship page. The derivation, the sources it rests on, and the
// reasons behind each weight are in
// docs/superpowers/specs/2026-12-18-scan-capture-relationship-value-design.md.
//
//   S  = 0.35·R + 0.25·F + 0.25·Q + 0.15·D          (tie strength, 0–1)
//   FV = V · p(status) · S                          (worth today)
//   PV = V · [p + (p_max − p) · S · A] + κ · M · A · S  (could become)

/** Stage probabilities: how likely a relationship at this status turns into realised value. */
export const STAGE_PROBABILITY: Record<string, number> = {
  New: 0.05,
  Connected: 0.1,
  Prospect: 0.15,
  "Follow Up": 0.2,
  Qualified: 0.25,
  "In Progress": 0.4,
  Opportunity: 0.5,
  Active: 0.7,
  Partner: 0.8,
  Customer: 0.9,
  Dormant: 0.02,
};

/** The best reachable stage (Customer). */
export const MAX_STAGE_PROBABILITY = 0.9;

/** Authority weight A from "Their role". Empty means unknown, weighted like a peer. */
export const AUTHORITY_WEIGHT: Record<string, number> = {
  "Decision-maker": 1,
  Influencer: 0.7,
  Peer: 0.5,
  Gatekeeper: 0.4,
  "": 0.5,
};

export const DECISION_ROLES = ["Decision-maker", "Influencer", "Gatekeeper", "Peer"] as const;

/** Weights of the four strength terms; they sum to 1. */
export const STRENGTH_WEIGHTS = { recency: 0.35, frequency: 0.25, reciprocity: 0.25, depth: 0.15 } as const;
/** Days for recency to halve without contact. */
export const RECENCY_HALF_LIFE_DAYS = 30;
/** Interactions (in 90 days) at which frequency reaches 1 − 1/e ≈ 0.63. */
export const FREQUENCY_SCALE = 3;
/** Share of the network's median deal that one introduction is expected to be worth. */
export const INTRODUCTION_RATE = 0.25;

/** Sources where the other person handed over their own details. */
const SHARED_BY_THEM = new Set(["public_card", "qr_scan", "card_scan"]);
const DEPTH_FIELDS = ["email", "phone", "company", "position", "met_at", "interest", "notes"] as const;

export interface ValueInputs {
  status: string;
  opportunity_value: number;
  currency: string;
  decision_role: string;
  source: string;
  last_interaction: string | null;
  interactions_90d: number;
  two_way_90d: number;
  email: string;
  phone: string;
  company: string;
  position: string;
  met_at: string;
  interest: string;
  notes: string;
}

export interface StrengthBreakdown {
  value: number;
  recency: number;
  frequency: number;
  reciprocity: number;
  depth: number;
  daysSinceContact: number | null;
  filledDetails: number;
}

export interface ValueResult {
  strength: StrengthBreakdown;
  /** Strength × 100, the number stored in `relationships.health`. */
  health: number;
  stageProbability: number;
  authority: number;
  faceValue: number;
  introductionValue: number;
  potentialValue: number;
}

const clamp01 = (n: number) => (Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0);
const nonNegative = (n: number) => (Number.isFinite(n) && n > 0 ? n : 0);

export function stageProbability(status: string): number {
  return STAGE_PROBABILITY[status] ?? STAGE_PROBABILITY.New;
}

export function authorityWeight(role: string): number {
  return AUTHORITY_WEIGHT[role] ?? AUTHORITY_WEIGHT[""];
}

export function strength(input: ValueInputs, now: Date = new Date()): StrengthBreakdown {
  const last = input.last_interaction ? new Date(input.last_interaction).getTime() : NaN;
  const daysSinceContact = Number.isFinite(last) ? Math.max(0, (now.getTime() - last) / 86_400_000) : null;
  const recency = daysSinceContact === null ? 0 : clamp01(2 ** (-daysSinceContact / RECENCY_HALF_LIFE_DAYS));

  const n = nonNegative(input.interactions_90d);
  const frequency = clamp01(1 - Math.exp(-n / FREQUENCY_SCALE));

  const sharedByThem = SHARED_BY_THEM.has(input.source) ? 1 : 0.5;
  const twoWayShare = n > 0 ? clamp01(nonNegative(input.two_way_90d) / n) : 0;
  const reciprocity = clamp01(0.5 * sharedByThem + 0.5 * twoWayShare);

  const filledDetails = DEPTH_FIELDS.filter((k) => String(input[k] ?? "").trim().length > 0).length;
  const depth = filledDetails / DEPTH_FIELDS.length;

  const w = STRENGTH_WEIGHTS;
  const value = clamp01(w.recency * recency + w.frequency * frequency + w.reciprocity * reciprocity + w.depth * depth);
  return { value, recency, frequency, reciprocity, depth, daysSinceContact, filledDetails };
}

export function relationshipValue(
  input: ValueInputs,
  { now = new Date(), medianValue = 0 }: { now?: Date; medianValue?: number } = {},
): ValueResult {
  const s = strength(input, now);
  const v = nonNegative(input.opportunity_value);
  const p = stageProbability(input.status);
  const a = authorityWeight(input.decision_role);

  const faceValue = v * p * s.value;
  const introductionValue = INTRODUCTION_RATE * nonNegative(medianValue) * a * s.value;
  const potentialValue = v * (p + Math.max(0, MAX_STAGE_PROBABILITY - p) * s.value * a) + introductionValue;

  return {
    strength: s,
    health: Math.round(s.value * 100),
    stageProbability: p,
    authority: a,
    faceValue,
    introductionValue,
    potentialValue,
  };
}

function contactPhrase(days: number | null): string {
  if (days === null) return "no contact recorded";
  if (days < 1) return "last contact today";
  const d = Math.round(days);
  return `last contact ${d} day${d === 1 ? "" : "s"} ago`;
}

/** One sentence a person can read: "Strength 78: last contact today, …". */
export function explainStrength(s: StrengthBreakdown, input: ValueInputs, _now: Date = new Date()): string {
  const parts = [
    contactPhrase(s.daysSinceContact),
    `${Math.round(nonNegative(input.interactions_90d))} interaction${input.interactions_90d === 1 ? "" : "s"} in 90 days`,
    SHARED_BY_THEM.has(input.source) ? "they shared their details" : "added by you",
    `${s.filledDetails} of ${DEPTH_FIELDS.length} details filled`,
  ];
  return `Strength ${Math.round(s.value * 100)}: ${parts.join(", ")}.`;
}

/** Median non-zero opportunity value in one currency: the "typical deal" an introduction is weighed against. */
export function medianOpportunityValue(
  rows: ReadonlyArray<{ opportunity_value: number; currency: string }>,
  currency: string,
): number {
  const values = rows
    .filter((r) => r.currency === currency && nonNegative(r.opportunity_value) > 0)
    .map((r) => r.opportunity_value)
    .sort((a, b) => a - b);
  if (!values.length) return 0;
  const mid = Math.floor(values.length / 2);
  return values.length % 2 ? values[mid] : (values[mid - 1] + values[mid]) / 2;
}

export interface CurrencyTotal {
  currency: string;
  face: number;
  potential: number;
  count: number;
}

/** Face and potential value summed per currency (no conversion). Largest potential first. */
export function networkTotals(rows: ReadonlyArray<ValueInputs>, now: Date = new Date()): CurrencyTotal[] {
  const byCurrency = new Map<string, CurrencyTotal>();
  const medians = new Map<string, number>();
  for (const row of rows) {
    const currency = row.currency || "PHP";
    if (!medians.has(currency)) medians.set(currency, medianOpportunityValue(rows, currency));
    const v = relationshipValue(row, { now, medianValue: medians.get(currency) });
    const t = byCurrency.get(currency) ?? { currency, face: 0, potential: 0, count: 0 };
    t.face += v.faceValue;
    t.potential += v.potentialValue;
    t.count += 1;
    byCurrency.set(currency, t);
  }
  return [...byCurrency.values()].sort((a, b) => b.potential - a.potential);
}

/**
 * "₱150,000 + $2,000": a per-currency total, largest first. Falls back to a
 * plain number (the old mixed-currency sum) when no breakdown is available.
 */
export function formatCurrencyTotals(byCurrency: Record<string, number> | undefined, fallback = 0): string {
  const entries = Object.entries(byCurrency ?? {}).filter(([, v]) => Number.isFinite(v) && v > 0);
  if (!entries.length) return byCurrency ? formatMoney(0, "PHP") : Math.round(fallback).toLocaleString();
  return entries
    .sort((a, b) => b[1] - a[1])
    .map(([currency, total]) => formatMoney(total, currency))
    .join(" + ");
}

/** "₱12,400" style money, compact above a million. */
export function formatMoney(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat("en-PH", {
      style: "currency",
      currency: currency || "PHP",
      maximumFractionDigits: 0,
      notation: Math.abs(amount) >= 1_000_000 ? "compact" : "standard",
    }).format(amount);
  } catch {
    return `${currency} ${Math.round(amount).toLocaleString()}`;
  }
}
