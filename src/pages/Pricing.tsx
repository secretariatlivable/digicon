import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Check, ShieldCheck } from "lucide-react";
import { PublicLayout } from "@/components/layout/Layouts";
import { SectionHeading } from "@/components/kit";
import { UpgradeRequiredDialog } from "@/components/UpgradeRequiredDialog";
import { buttonVariants } from "@/components/ui/button";
// Session comes from Supabase Auth; the plan itself (isPaid) is derived from the
// FastAPI account, which is also where the paid plans below are priced.
import { useAuth } from "@/lib/auth";
import { apiGet } from "@/lib/api";
import { formatPlanPrice, type PlanOption } from "@/lib/pricing";
import { STARTUP_MAX_CARDS } from "@/lib/entitlements";
import { cn } from "@/lib/utils";
import type { DigiConPlanId } from "@/config/paypalPlans";

const FREE_FEATURES = [
  `${STARTUP_MAX_CARDS} digital business cards`,
  "QR code sharing",
  "Shareable card URL",
  "Contact capture",
] as const;

const PAID_FEATURES = [
  "Everything in Free",
  "More than 2 cards, with no cap",
  "Analytics",
  "Data export",
  "Wallet pass export",
  "Landing page and installable app",
  "Relationship Workspace pipeline",
] as const;

/**
 * A gated feature (see src/lib/entitlements.ts) can send a visitor here with
 * router state instead of a bare link, e.g.
 *   navigate("/pricing", { state: { message: walletUpgradeMessage("apple"), suggestedPlan: "starter" } })
 * so the reason for landing on /pricing survives the redirect.
 */
interface UpgradeRedirectState {
  title?: string;
  message?: string;
  suggestedPlan?: Exclude<DigiConPlanId, "startup">;
}

export default function Pricing() {
  const { session, isPaid } = useAuth();
  const plans = useQuery({
    queryKey: ["plans"],
    queryFn: () => apiGet<PlanOption[]>("/payments/plans"),
  });
  const location = useLocation();
  const navigate = useNavigate();

  const upgradeContext = (location.state ?? null) as UpgradeRedirectState | null;
  const [showUpgradeDialog, setShowUpgradeDialog] = useState(
    Boolean(upgradeContext?.message),
  );

  const closeUpgradeDialog = () => {
    setShowUpgradeDialog(false);
    // Drop the router state so a refresh or back-navigation doesn't reopen it.
    navigate(location.pathname, { replace: true, state: null });
  };

  return (
    <PublicLayout>
      <div className="mx-auto max-w-6xl px-4 py-12">
        <div className="text-center">
          <p className="label-caps">Pricing</p>
          <h1 className="font-heading text-3xl font-extrabold sm:text-4xl">
            Free to discover. Paid when it becomes infrastructure.
          </h1>
          <p className="dense mx-auto mt-3 max-w-xl text-muted-foreground">
            Use the core relationship workspace for free. Upgrade when DigiCon becomes the system of
            record for your professional network.
          </p>
        </div>

        {isPaid && (
          <p className="mt-6 flex items-center justify-center gap-1 text-sm font-semibold text-sky">
            <ShieldCheck className="h-4 w-4" aria-hidden="true" />
            You are on DigiCon Pro.
          </p>
        )}

        <div
          className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3"
          data-testid="pricing-plans"
        >
          <PlanCard
            testId="plan-startup"
            name="Startup"
            price="Free"
            description="Get started with digital cards and essential sharing tools."
            features={FREE_FEATURES}
          >
            <Link
              to={session ? "/dashboard" : "/signup"}
              className={cn(buttonVariants({ variant: "outline" }), "w-full")}
              data-testid="plan-startup-cta"
            >
              {session ? "Go to dashboard" : "Start free"}
            </Link>
          </PlanCard>

          {plans.isLoading && (
            <p className="dense text-sm text-muted-foreground" data-testid="plans-loading">
              Loading plans…
            </p>
          )}
          {plans.isError && (
            <p className="dense text-sm text-destructive" role="alert" data-testid="plans-error">
              We could not load paid plans right now. Please refresh and try again.
            </p>
          )}
          {plans.data?.map((plan) => (
            <PlanCard
              key={plan.id}
              testId={`plan-${plan.id}`}
              name={plan.label}
              price={formatPlanPrice(plan)}
              description="Paid plan, billed in US dollars."
              features={PAID_FEATURES}
              highlight
            >
              <Link
                to={session ? "/billing" : "/signup"}
                className={cn(buttonVariants(), "w-full")}
                data-testid={`plan-${plan.id}-cta`}
              >
                {isPaid ? "Manage billing" : session ? "Upgrade" : "Sign up to upgrade"}
              </Link>
            </PlanCard>
          ))}
        </div>

        <section
          className="glass mt-10 rounded-2xl p-5 text-center"
          aria-labelledby="pricing-security-title"
        >
          <SectionHeading
            eyebrow="Billing"
            title="Server-verified, not client-trusted"
            testId="pricing-security-heading"
          />
          <p
            id="pricing-security-title"
            className="dense mx-auto max-w-2xl text-sm text-muted-foreground"
          >
            All prices are in US dollars. DigiCon only grants a paid plan after the payment is
            confirmed server-side, never from anything the browser reports on its own.
          </p>
        </section>
      </div>

      <UpgradeRequiredDialog
        open={showUpgradeDialog}
        onClose={closeUpgradeDialog}
        title={upgradeContext?.title ?? "Upgrade when DigiCon becomes essential"}
        message={
          upgradeContext?.message ??
          "This capability is available on a paid DigiCon plan."
        }
        suggestedPlan={upgradeContext?.suggestedPlan}
      />
    </PublicLayout>
  );
}

function PlanCard({
  testId,
  name,
  price,
  description,
  features,
  highlight,
  children,
}: {
  testId: string;
  name: string;
  price: string;
  description: string;
  features: readonly string[];
  highlight?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div
      className={cn("relative flex flex-col rounded-2xl p-6", highlight ? "metal-edge" : "glass")}
      data-testid={testId}
    >
      <p className="label-caps">{name}</p>
      <p className={cn("metric mt-1 text-3xl", highlight && "gold-text")}>{price}</p>
      <p className="dense mt-1 text-sm text-muted-foreground">{description}</p>
      <ul className="dense mt-5 flex-1 space-y-2 text-sm" data-testid={`${testId}-features`}>
        {features.map((feature) => (
          <li key={feature} className="flex items-start gap-2">
            <Check className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
            <span>{feature}</span>
          </li>
        ))}
      </ul>
      <div className="mt-6 space-y-2">{children}</div>
    </div>
  );
}
