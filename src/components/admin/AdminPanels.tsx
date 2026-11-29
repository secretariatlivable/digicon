import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ErrorState, LoadingState } from "@/components/kit";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { apiGet, apiPatch } from "@/lib/api";
import type { AdminUserRow } from "@/types";

export function AdminUsersTable() {
  const qc = useQueryClient();
  const users = useQuery({ queryKey: ["admin-users"], queryFn: () => apiGet<AdminUserRow[]>("/admin/users") });

  const changePlan = useMutation({
    mutationFn: ({ id, plan }: { id: string; plan: string }) =>
      apiPatch<AdminUserRow>(`/admin/users/${id}/plan`, { plan }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin-users"] });
      qc.invalidateQueries({ queryKey: ["admin-stats"] });
      toast.success("Plan updated");
    },
    onError: () => toast.error("Couldn't change that plan."),
  });

  return (
    <section className="glass rounded-xl p-5">
      {users.isLoading && <LoadingState testId="admin-users-loading" />}
      {users.isError && <ErrorState testId="admin-users-error" />}
      {users.data && (
        <Table data-testid="admin-users-table">
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Email</TableHead>
              <TableHead>Role</TableHead>
              <TableHead>Plan</TableHead>
              <TableHead>Connections</TableHead>
              <TableHead className="text-right">Action</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {users.data.map((u) => (
              <TableRow key={u.id} data-testid={`admin-user-${u.id}`}>
                <TableCell className="font-medium">{u.name}</TableCell>
                <TableCell className="dense">{u.email}</TableCell>
                <TableCell className="dense">{u.role}</TableCell>
                <TableCell>
                  <Badge variant={u.plan === "free" ? "secondary" : "outline"} className="dense">
                    {u.plan}
                  </Badge>
                </TableCell>
                <TableCell className="dense">{u.connections}</TableCell>
                <TableCell className="text-right">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => changePlan.mutate({ id: u.id, plan: u.plan === "free" ? "pro" : "free" })}
                    data-testid={`admin-toggle-plan-${u.id}`}
                  >
                    {u.plan === "free" ? "Grant Pro" : "Revoke Pro"}
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </section>
  );
}

export { AdminBlogCms } from "./BlogCms";
