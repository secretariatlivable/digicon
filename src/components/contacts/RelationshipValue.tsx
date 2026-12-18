import { HealthBar } from "@/components/kit";
import { explainStrength, formatMoney, relationshipValue, type ValueInputs } from "@/lib/relationshipValue";
import { cn } from "@/lib/utils";

/**
 * Strength, face value and potential value for one relationship, each with a
 * plain explanation. The formula lives in src/lib/relationshipValue.ts.
 */
export function RelationshipValueSummary({
  input,
  medianValue = 0,
  compact = false,
  testId = "relationship-value",
  className,
}: {
  input: ValueInputs;
  medianValue?: number;
  compact?: boolean;
  testId?: string;
  className?: string;
}) {
  const v = relationshipValue(input, { medianValue });
  const currency = input.currency || "PHP";
  const why = explainStrength(v.strength, input);
  const faceWhy = `Face value = stated value × ${Math.round(v.stageProbability * 100)}% chance at "${input.status}" × strength ${v.health}.`;
  const potentialWhy =
    `Potential value = what closing the gap to Customer is worth, scaled by strength and their role` +
    (v.introductionValue > 0 ? `, plus ${formatMoney(v.introductionValue, currency)} for introductions they could make.` : ".");

  if (compact) {
    return (
      <div className={cn("dense flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground", className)} data-testid={testId}>
        <span title={faceWhy}>
          Face <span className="font-medium text-foreground">{formatMoney(v.faceValue, currency)}</span>
        </span>
        <span title={potentialWhy}>
          Potential <span className="font-medium text-sky">{formatMoney(v.potentialValue, currency)}</span>
        </span>
      </div>
    );
  }

  return (
    <div className={cn("space-y-3", className)} data-testid={testId}>
      <div>
        <p className="label-caps mb-1">Strength</p>
        <HealthBar value={v.health} testId={`${testId}-strength`} />
        <p className="dense mt-1 text-xs text-muted-foreground">{why}</p>
      </div>
      <dl className="grid grid-cols-2 gap-3">
        <div>
          <dt className="label-caps">Face value</dt>
          <dd className="font-heading text-lg font-semibold" data-testid={`${testId}-face`}>
            {formatMoney(v.faceValue, currency)}
          </dd>
          <p className="dense text-xs text-muted-foreground">{faceWhy}</p>
        </div>
        <div>
          <dt className="label-caps">Potential value</dt>
          <dd className="font-heading text-lg font-semibold text-sky" data-testid={`${testId}-potential`}>
            {formatMoney(v.potentialValue, currency)}
          </dd>
          <p className="dense text-xs text-muted-foreground">{potentialWhy}</p>
        </div>
      </dl>
    </div>
  );
}

/** The ValueInputs for a saved relationship. */
export function valueInputsOf(r: {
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
  event: string;
  interest: string;
  notes: string;
}): ValueInputs {
  return { ...r, met_at: r.met_at || r.event };
}
