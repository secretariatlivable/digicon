import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ErrorState, LoadingState } from "@/components/kit";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { apiGet, apiPatch } from "@/lib/api";
import { errorMessage } from "@/lib/dataMappers";
import { cn } from "@/lib/utils";
import type { AdminUserRow } from "@/types";

export type AdminUserFilter = "all" | "pro" | "pro_onboarded" | "onboarded" | "not_onboarded" | "free";

export const ADMIN_USER_FILTERS: { id: AdminUserFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "pro", label: "Pro" },
  { id: "pro_onboarded", label: "Pro · onboarded" },
  { id: "onboarded", label: "Onboarded" },
  { id: "not_onboarded", label: "Not onboarded" },
  { id: "free", label: "Free" },
];

/** Admins are always Pro, so "Pro" means paying (or admin-granted) customers. */
export function filterAdminUsers(rows: AdminUserRow[], filter: AdminUserFilter): AdminUserRow[] {
  const isPro = (u: AdminUserRow) => u.plan !== "free" && u.role !== "super_admin";
  switch (filter) {
    case "pro":
      return rows.filter(isPro);
    case "pro_onboarded":
      return rows.filter((u) => isPro(u) && u.onboarded);
    case "onboarded":
      return rows.filter((u) => u.onboarded);
    case "not_onboarded":
      return rows.filter((u) => !u.onboarded);
    case "free":
      return rows.filter((u) => u.plan === "free");
    default:
      return rows;
  }
}

const shortDate = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "—";

export function AdminUsersTable() {
  const qc = useQueryClient();
  const [filter, setFilter] = useState<AdminUserFilter>("all");
  const users = useQuery({ queryKey: ["admin-users"], queryFn: () => apiGet<AdminUserRow[]>("/admin/users") });
  const rows = useMemo(() => filterAdminUsers(users.data ?? [], filter), [users.data, filter]);

  const changePlan = useMutation({
    mutationFn: ({ id, plan }: { id: string; plan: string }) =>
      apiPatch<AdminUserRow>(`/admin/users/${id}/plan`, { plan }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin-users"] });
      qc.invalidateQueries({ queryKey: ["admin-stats"] });
      toast.success("Plan updated");
    },
    onError: (err) => toast.error(errorMessage(err, "Couldn't change that plan.")),
  });

  return (
    <section className="glass space-y-4 rounded-xl p-5">
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Filter users">
        {ADMIN_USER_FILTERS.map((f) => {
          const count = filterAdminUsers(users.data ?? [], f.id).length;
          return (
            <button
              key={f.id}
              type="button"
              role="tab"
              aria-selected={filter === f.id}
              onClick={() => setFilter(f.id)}
              className={cn(
                "glass-soft rounded-full px-3 py-1 text-xs transition-colors duration-200",
                filter === f.id ? "border-sky/60 bg-primary/12 text-foreground" : "text-muted-foreground hover:border-primary/30",
              )}
              data-testid={`admin-filter-${f.id}`}
            >
              {f.label} <span className="metric">{count}</span>
            </button>
          );
        })}
      </div>

      {users.isLoading && <LoadingState testId="admin-users-loading" />}
      {users.isError && <ErrorState testId="admin-users-error" />}
      {users.data && (
        <div className="overflow-x-auto">
          <Table data-testid="admin-users-table">
            <TableHeader>
              <TableRow>
                <TableHead>Person</TableHead>
                <TableHead>Plan</TableHead>
                <TableHead>Onboarded</TableHead>
                <TableHead className="text-right">Cards</TableHead>
                <TableHead className="text-right">Views</TableHead>
                <TableHead className="text-right">Connections</TableHead>
                <TableHead className="text-right">Open follow-ups</TableHead>
                <TableHead>Joined</TableHead>
                <TableHead>Last active</TableHead>
                <TableHead className="text-right">Paid</TableHead>
                <TableHead className="text-right">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((u) => {
                const admin = u.role === "super_admin";
                return (
                  <TableRow key={u.id} data-testid={`admin-user-${u.id}`}>
                    <TableCell>
                      <p className="font-medium">{u.name || "—"}</p>
                      <p className="dense text-xs text-muted-foreground">{u.email}</p>
                      {(u.title || u.company) && (
                        <p className="dense text-xs text-muted-foreground">{[u.title, u.company].filter(Boolean).join(" · ")}</p>
                      )}
                    </TableCell>
                    <TableCell>
                      <Badge variant={u.plan === "free" ? "secondary" : "outline"} className="dense">
                        {admin ? "Super admin · Pro" : u.plan}
                      </Badge>
                      {!admin && u.plan !== "free" && (
                        <p className="dense mt-1 text-xs text-muted-foreground">
                          {u.plan_expires_at ? `until ${shortDate(u.plan_expires_at)}` : "no end date"}
                        </p>
                      )}
                    </TableCell>
                    <TableCell className="dense">{u.onboarded ? "Yes" : "Not yet"}</TableCell>
                    <TableCell className="metric text-right">{u.cards ?? 0}</TableCell>
                    <TableCell className="metric text-right">{u.card_views ?? 0}</TableCell>
                    <TableCell className="metric text-right">
                      {u.connections}
                      {(u.captured_via_card ?? 0) > 0 && (
                        <span className="block text-xs text-muted-foreground">{u.captured_via_card} via card</span>
                      )}
                    </TableCell>
                    <TableCell className="metric text-right">{u.followups_open ?? 0}</TableCell>
                    <TableCell className="dense text-xs">{shortDate(u.created_at)}</TableCell>
                    <TableCell className="dense text-xs">{shortDate(u.last_active)}</TableCell>
                    <TableCell className="metric text-right">${(u.paid_total ?? 0).toFixed(0)}</TableCell>
                    <TableCell className="text-right">
                      {admin ? (
                        <span className="dense text-xs text-muted-foreground">Always Pro</span>
                      ) : (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => changePlan.mutate({ id: u.id, plan: u.plan === "free" ? "pro" : "free" })}
                          data-testid={`admin-toggle-plan-${u.id}`}
                        >
                          {u.plan === "free" ? "Grant Pro" : "Revoke Pro"}
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
              {rows.length === 0 && (
                <TableRow>
                  <TableCell colSpan={11} className="dense py-6 text-center text-sm text-muted-foreground">
                    No accounts match this filter yet.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>
      )}
      <p className="dense text-xs text-muted-foreground">
        Counts only. Nobody's contacts, notes or follow-up details are shown here: each person's workspace stays theirs.
      </p>
    </section>
  );
}

export { AdminBlogCms } from "./BlogCms";
