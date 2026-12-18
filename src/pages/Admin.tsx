import { useQuery } from "@tanstack/react-query";
import { AdminBlogCms, AdminUsersTable } from "@/components/admin/AdminPanels";
import { AdminAnnouncements } from "@/components/admin/Announcements";
import { LoadingState, MetricCard, SectionHeading } from "@/components/kit";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { apiGet } from "@/lib/api";
import type { AdminStats } from "@/types";

const money = (value: number) =>
  new Intl.NumberFormat(undefined, { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(value);

export default function Admin() {
  const stats = useQuery({ queryKey: ["admin-stats"], queryFn: () => apiGet<AdminStats>("/admin/stats") });

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <SectionHeading eyebrow="Super admin" title="Platform administration" testId="admin-heading" />

      {stats.isLoading && <LoadingState testId="admin-stats-loading" />}
      {stats.data && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4" data-testid="admin-metrics">
          <MetricCard
            label="Users"
            value={stats.data.users}
            hint={`${stats.data.onboarded_users ?? 0} onboarded · ${stats.data.new_users_30d ?? 0} new in 30 days`}
            testId="admin-metric-users"
          />
          <MetricCard
            label="Pro users"
            value={stats.data.paid_users}
            hint={`${stats.data.paid_onboarded ?? 0} onboarded · ${stats.data.pro_expiring_7d ?? 0} ending within 7 days`}
            tone="gold"
            testId="admin-metric-pro"
          />
          <MetricCard
            label="Revenue"
            value={money(stats.data.revenue_total ?? 0)}
            hint={`${money(stats.data.revenue_30d ?? 0)} from ${stats.data.payments_30d ?? 0} payments in 30 days`}
            tone="gold"
            testId="admin-metric-revenue"
          />
          <MetricCard
            label="Connections"
            value={stats.data.relationships}
            hint={`${stats.data.captured_via_card ?? 0} captured from a shared card`}
            tone="cyan"
            testId="admin-metric-relationships"
          />
          <MetricCard
            label="Cards"
            value={stats.data.cards}
            hint={`${stats.data.card_views ?? 0} views`}
            tone="cyan"
            testId="admin-metric-cards"
          />
          <MetricCard label="Follow-ups" value={stats.data.followups} tone="cyan" testId="admin-metric-followups" />
          <MetricCard label="Admins" value={stats.data.admins ?? 0} hint="Always Pro" testId="admin-metric-admins" />
          <MetricCard
            label="Articles"
            value={stats.data.posts}
            hint={`${stats.data.published_posts} published`}
            tone="gold"
            testId="admin-metric-posts"
          />
        </div>
      )}

      <Tabs defaultValue="users">
        <TabsList variant="line">
          <TabsTrigger value="users" data-testid="admin-tab-users">
            Users & plans
          </TabsTrigger>
          <TabsTrigger value="cms" data-testid="admin-tab-cms">
            Blog CMS
          </TabsTrigger>
          <TabsTrigger value="announcements" data-testid="admin-tab-announcements">
            Announcements
          </TabsTrigger>
        </TabsList>

        <TabsContent value="users" className="pt-4">
          <AdminUsersTable />
        </TabsContent>
        <TabsContent value="cms" className="pt-4">
          <AdminBlogCms />
        </TabsContent>
        <TabsContent value="announcements" className="pt-4">
          <AdminAnnouncements />
        </TabsContent>
      </Tabs>
    </div>
  );
}
