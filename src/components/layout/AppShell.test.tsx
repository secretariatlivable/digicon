// Server-renders the real sidebar to prove the Super Admin entry is only shown
// to admins. (The /admin and /tools routes are also guarded by Protected
// adminOnly, and every admin RPC re-checks the role in Postgres.)
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { ThemeProvider } from "@/components/theme-provider";
import { I18nProvider } from "@/lib/i18nContext";
import { describe, expect, it, vi } from "vitest";

const auth = { user: { name: "Test User", avatar_url: "", email: "t@x.ph" }, isAdmin: false, isPaid: false };

vi.mock("@/lib/auth", () => ({ useAuth: () => auth }));
vi.mock("@/lib/session", () => ({ useSession: () => ({ endSession: async () => {} }) }));
vi.mock("@/components/notifications/NotificationBell", () => ({ NotificationBell: () => null }));

const { default: AppShell } = await import("@/components/layout/AppShell");

function render(isAdmin: boolean, isPaid = false) {
  auth.isAdmin = isAdmin;
  auth.isPaid = isPaid;
  return renderToStaticMarkup(
    <ThemeProvider scopeToApp>
    <I18nProvider>
    <MemoryRouter initialEntries={["/dashboard"]}>
      <AppShell>
        <p>page</p>
      </AppShell>
    </MemoryRouter>
    </I18nProvider>
    </ThemeProvider>,
  );
}

describe("AppShell navigation", () => {
  it("hides Super Admin from a regular user, paid or not", () => {
    for (const paid of [false, true]) {
      const html = render(false, paid);
      expect(html).not.toContain("Super Admin");
      expect(html).not.toContain('href="/admin"');
    }
  });

  it("shows Super Admin to an admin", () => {
    const html = render(true);
    expect(html).toContain("Super Admin");
    expect(html).toContain('href="/admin"');
  });

  it("shows the upgrade card only to free users", () => {
    expect(render(false, false)).toContain("sidebar-upgrade-card");
    expect(render(false, true)).not.toContain("sidebar-upgrade-card");
  });
});
