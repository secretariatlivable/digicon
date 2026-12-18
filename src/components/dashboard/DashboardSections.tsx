import { Link } from "react-router-dom";
import {
  ArrowUpRight,
  BarChart3,
  CalendarClock,
  CreditCard,
  PlusCircle,
  Share2,
  UserPlus,
  Users,
} from "lucide-react";
import type { UseQueryResult } from "@tanstack/react-query";
import CardCanvas from "@/components/card/CardCanvas";
import {
  Avatar,
  EmptyState,
  ErrorState,
  HealthBar,
  LoadingState,
  MetricCard,
  QuickAction,
  SectionHeading,
  StatusBadge,
} from "@/components/kit";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { DashboardSummary, DigitalCard, FollowUp, Relationship } from "@/types";
import { useI18n } from "@/lib/i18nContext";

export function QuickActions() {
  const { t } = useI18n();
  return (
    <section aria-label={t("dash.quick.aria")}>
      <SectionHeading eyebrow={t("dash.quick.eyebrow")} title={t("dash.quick.title")} testId="dashboard-quick-actions-heading" />
      <div className="grid grid-cols-3 gap-3 sm:grid-cols-6">
        <QuickAction icon={<PlusCircle className="h-4 w-4" />} label={t("dash.quick.createCard")} to="/cards/new" testId="quick-create-card" />
        <QuickAction icon={<Share2 className="h-4 w-4" />} label={t("dash.quick.shareCard")} to="/share" testId="quick-share-card" />
        <QuickAction icon={<UserPlus className="h-4 w-4" />} label={t("dash.quick.addContact")} to="/contacts?new=1" testId="quick-add-contact" />
        <QuickAction icon={<CalendarClock className="h-4 w-4" />} label={t("dash.quick.addFollowup")} to="/followups?new=1" testId="quick-add-followup" />
        <QuickAction icon={<Users className="h-4 w-4" />} label={t("dash.quick.viewNetwork")} to="/contacts" testId="quick-view-network" />
        <QuickAction icon={<BarChart3 className="h-4 w-4" />} label={t("dash.quick.analytics")} to="/analytics" testId="quick-view-analytics" />
      </div>
    </section>
  );
}

export function AttentionMetrics({ query }: { query: UseQueryResult<DashboardSummary> }) {
  const { t } = useI18n();
  const s = query.data;
  return (
    <section aria-label={t("dash.glance.aria")}>
      <SectionHeading eyebrow={t("dash.glance.eyebrow")} title={t("dash.glance.title")} testId="dashboard-metrics-heading" />
      {query.isLoading && <LoadingState testId="dashboard-metrics-loading" />}
      {query.isError && <ErrorState testId="dashboard-metrics-error" />}
      {s && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <MetricCard label={t("dash.metric.connections")} value={s.connections} hint={t("dash.metric.newIn30", { count: s.new_connections_30d })} testId="metric-connections" />
          <MetricCard
            label={t("dash.metric.due")}
            value={s.followups_due}
            hint={s.followups_overdue > 0 ? t("dash.metric.overdueCount", { count: s.followups_overdue }) : t("dash.metric.onSchedule")}
            tone={s.followups_overdue > 0 ? "danger" : "cyan"}
            testId="metric-followups-due"
          />
          <MetricCard label={t("dash.metric.opportunities")} value={s.opportunities} hint={t("dash.metric.inPlay", { amount: `$${s.opportunity_value.toLocaleString()}` })} tone="gold" testId="metric-opportunities" />
          <MetricCard label={t("dash.metric.views")} value={s.card_views} hint={t("dash.metric.viewsHint")} tone="cyan" testId="metric-card-views" />
        </div>
      )}
    </section>
  );
}

export function FollowUpsPanel({ query }: { query: UseQueryResult<FollowUp[]> }) {
  const { t } = useI18n();
  const open = (query.data ?? []).filter((f) => f.status !== "Completed").slice(0, 4);
  return (
    <section className="glass rounded-xl p-5" aria-label={t("dash.due.aria")}>
      <SectionHeading
        eyebrow={t("dash.followup.eyebrow")}
        title={t("dash.followup.title")}
        action={
          <Link to="/followups" className="dense text-sm text-sky hover:underline" data-testid="dashboard-followups-link">
            View all
          </Link>
        }
      />
      {query.isLoading && <LoadingState testId="dashboard-followups-loading" />}
      {query.isError && <ErrorState testId="dashboard-followups-error" />}
      {query.data && open.length === 0 && (
        <EmptyState
          title={t("dash.followup.emptyTitle")}
          body={t("dash.followup.emptyBody")}
          action={
            <Link to="/contacts?new=1" className={buttonVariants({ size: "sm" })} data-testid="dashboard-empty-add-contact">
              Add Your First Connection
            </Link>
          }
          testId="dashboard-followups-empty"
        />
      )}
      <ul className="space-y-2.5">
        {open.map((f) => (
          <li key={f.id}>
            <Link
              to={`/contacts/${f.relationship_id}`}
              className="glass-soft flex items-center gap-3 rounded-lg p-3 transition-colors duration-200 hover:border-primary/40"
              data-testid={`dashboard-followup-${f.id}`}
            >
              <Avatar name={f.contact_name} size="sm" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{f.title}</p>
                <p className="dense truncate text-xs text-muted-foreground">
                  {f.contact_name}
                  {f.contact_company ? ` · ${f.contact_company}` : ""} · {t("fu.due", { date: f.due_date })}
                </p>
              </div>
              <StatusBadge status={f.overdue ? "Overdue" : f.status} />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function RecentRelationshipsPanel({ query }: { query: UseQueryResult<Relationship[]> }) {
  const { t } = useI18n();
  const recent = (query.data ?? []).slice(0, 4);
  return (
    <section className="glass rounded-xl p-5" aria-label={t("dash.recent.aria")}>
      <SectionHeading
        eyebrow={t("dash.recent.eyebrow")}
        title={t("dash.recent.title")}
        action={
          <Link to="/contacts" className="dense text-sm text-sky hover:underline" data-testid="dashboard-contacts-link">
            Open network
          </Link>
        }
      />
      {query.isError && <ErrorState testId="dashboard-contacts-error" />}
      {query.data && recent.length === 0 && (
        <EmptyState
          title={t("dash.recent.emptyTitle")}
          body={t("dash.recent.emptyBody")}
          action={
            <Link to="/contacts?new=1" className={buttonVariants({ size: "sm" })} data-testid="dashboard-empty-contacts-cta">
              Add Your First Connection
            </Link>
          }
          testId="dashboard-contacts-empty"
        />
      )}
      <ul className="space-y-2.5">
        {recent.map((r) => (
          <li key={r.id}>
            <Link
              to={`/contacts/${r.id}`}
              className="glass-soft flex items-center gap-3 rounded-lg p-3 transition-colors duration-200 hover:border-primary/40"
              data-testid={`dashboard-contact-${r.id}`}
            >
              <Avatar name={r.name} url={r.avatar_url || undefined} size="sm" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{r.name}</p>
                <p className="dense truncate text-xs text-muted-foreground">
                  {r.position}
                  {r.company ? ` @ ${r.company}` : ""} · met at {r.event || r.met_at || "—"}
                </p>
              </div>
              <StatusBadge status={r.status} />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function CardPanel({ query }: { query: UseQueryResult<DigitalCard[]> }) {
  const { t } = useI18n();
  const card = query.data?.[0];
  return (
    <section className="glass rounded-xl p-5" aria-label={t("dash.card.aria")}>
      <SectionHeading
        eyebrow={t("dash.card.eyebrow")}
        title={t("dash.card.title")}
        action={
          card ? (
            <Link to={`/cards/${card.id}`} className="dense text-sm text-sky hover:underline" data-testid="dashboard-edit-card">
              Edit
            </Link>
          ) : undefined
        }
      />
      {query.isLoading && <LoadingState testId="dashboard-card-loading" />}
      {card ? (
        <>
          <CardCanvas card={card} testId="dashboard-card-preview" />
          <Link
            to={`/c/${card.slug}`}
            className={cn(buttonVariants({ variant: "outline", size: "sm" }), "mt-3 w-full")}
            data-testid="dashboard-view-public-card"
          >
            View public card
            <ArrowUpRight className="ml-2 h-4 w-4" aria-hidden />
          </Link>
        </>
      ) : (
        !query.isLoading && (
          <EmptyState
            icon={<CreditCard className="h-5 w-5" />}
            title={t("dash.card.emptyTitle")}
            body={t("dash.card.emptyBody")}
            action={
              <Link to="/cards/new" className={buttonVariants({ size: "sm" })} data-testid="dashboard-create-card-cta">
                Create Card
              </Link>
            }
            testId="dashboard-card-empty"
          />
        )
      )}
    </section>
  );
}

export function HealthPanel({ summary, isPaid }: { summary: DashboardSummary; isPaid: boolean }) {
  const { t } = useI18n();
  const rows = [
    { label: t("dash.health.active"), value: summary.active_relationships, testId: "dashboard-active-count" },
    { label: t("dash.health.quiet"), value: summary.dormant_relationships, testId: "dashboard-dormant-count" },
    { label: t("dash.health.completed"), value: summary.followups_completed, testId: "dashboard-completed-count" },
  ];
  return (
    <section className="glass rounded-xl p-5" aria-label={t("dash.health.aria")}>
      <SectionHeading eyebrow={t("dash.health.eyebrow")} title={t("dash.health.title")} />
      <HealthBar value={summary.relationship_health} testId="dashboard-health-bar" />
      <dl className="dense mt-4 space-y-2 text-sm">
        {rows.map((row) => (
          <div key={row.label} className="flex justify-between">
            <dt className="text-muted-foreground">{row.label}</dt>
            <dd data-testid={row.testId}>{row.value}</dd>
          </div>
        ))}
      </dl>
      <Link
        to="/analytics"
        className={cn(buttonVariants({ variant: "outline", size: "sm" }), "mt-4 w-full")}
        data-testid="dashboard-analytics-cta"
      >
        {isPaid ? t("dash.health.openAnalytics") : t("dash.health.seePro")}
      </Link>
    </section>
  );
}
