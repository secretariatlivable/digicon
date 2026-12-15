import { describe, expect, it, vi } from "vitest";
import type { AdminUserRow } from "@/types";

vi.mock("@/lib/supabase", () => ({ supabase: {} }));
vi.mock("./BlogCms", () => ({ AdminBlogCms: () => null }));
const { filterAdminUsers } = await import("@/components/admin/AdminPanels");

const row = (id: string, plan: string, onboarded: boolean, role = "user"): AdminUserRow => ({
  id, email: `${id}@x.ph`, name: id, role, plan, onboarded, connections: 0,
});
const rows = [
  row("free-new", "free", false),
  row("free-on", "free", true),
  row("pro-new", "pro", false),
  row("pro-on", "pro", true),
  row("admin", "pro", true, "super_admin"),
];
const ids = (r: AdminUserRow[]) => r.map((u) => u.id);

describe("filterAdminUsers", () => {
  it("counts paying Pro users apart from admins", () => {
    expect(ids(filterAdminUsers(rows, "pro"))).toEqual(["pro-new", "pro-on"]);
    expect(ids(filterAdminUsers(rows, "pro_onboarded"))).toEqual(["pro-on"]);
  });

  it("splits onboarded from not yet onboarded", () => {
    expect(ids(filterAdminUsers(rows, "onboarded"))).toEqual(["free-on", "pro-on", "admin"]);
    expect(ids(filterAdminUsers(rows, "not_onboarded"))).toEqual(["free-new", "pro-new"]);
    expect(filterAdminUsers(rows, "all")).toHaveLength(5);
  });
});
