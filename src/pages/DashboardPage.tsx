import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Share2 } from "lucide-react";
import { Avatar } from "@/components/kit";
import {
  AttentionMetrics,
  CardPanel,
  FollowUpsPanel,
  HealthPanel,
  QuickActions,
  RecentRelationshipsPanel,
} from "@/components/dashboard/DashboardSections";
import { buttonVariants } from "@/components/ui/button";
import { apiGet } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18nContext";
import type { DashboardSummary, DigitalCard, FollowUp, Relationship } from "@/types";

export default function Dashboard() {
  const { user, isPaid } = useAuth();
  const { t } = useI18n();
  const summary = useQuery({ queryKey: ["dashboard"], queryFn: () => apiGet<DashboardSummary>("/dashboard") });
  const cards = useQuery({ queryKey: ["cards"], queryFn: () => apiGet<DigitalCard[]>("/cards") });
  const followups = useQuery({ queryKey: ["followups", ""], queryFn: () => apiGet<FollowUp[]>("/followups") });
  const contacts = useQuery({
    queryKey: ["relationships", "", "", ""],
    queryFn: () => apiGet<Relationship[]>("/relationships"),
  });

  const due = summary.data?.followups_due ?? 0;

  return (
    <div className="mx-auto max-w-6xl space-y-8">
      <header className="animate-rise flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Avatar name={user?.name ?? "DigiCon"} url={user?.avatar_url || undefined} testId="dashboard-avatar" />
          <div>
            <p className="label-caps">
              {isPaid ? t("dash.planPro") : t("dash.planFree")} · {user?.company || t("dash.yourWorkspace")}
            </p>
            <h1 className="font-heading text-2xl font-extrabold" data-testid="dashboard-greeting">
              {due > 0
                ? due === 1
                  ? t("dash.waiting.one")
                  : t("dash.waiting.many", { count: due })
                : t("dash.welcome", { name: (user?.name || t("dash.there")).split(" ")[0] })}
            </h1>
          </div>
        </div>
        <Link to="/share" className={buttonVariants({ size: "sm" })} data-testid="dashboard-share-cta">
          <Share2 className="mr-2 h-4 w-4" aria-hidden />
          {t("dash.shareCta")}
        </Link>
      </header>

      <QuickActions />
      <AttentionMetrics query={summary} />

      <div className="grid gap-6 lg:grid-cols-[1.15fr_0.85fr]">
        <div className="space-y-6">
          <FollowUpsPanel query={followups} />
          <RecentRelationshipsPanel query={contacts} />
        </div>
        <div className="space-y-6">
          <CardPanel query={cards} />
          {summary.data && <HealthPanel summary={summary.data} isPaid={isPaid} />}
        </div>
      </div>
    </div>
  );
}
