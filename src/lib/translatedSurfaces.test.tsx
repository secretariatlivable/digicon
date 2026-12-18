// The app shell, Dashboard header and Follow-ups heading follow the chosen language.
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { ThemeProvider } from "@/components/theme-provider";

const lang = vi.hoisted(() => ({ current: "fil" as "en" | "fil" }));
vi.mock("@/lib/i18nContext", async () => {
  const { translate } = await import("@/lib/i18n");
  return {
    useI18n: () => ({ lang: lang.current, t: (k: never, v: never) => translate(k, lang.current, v), locale: "fil-PH" }),
  };
});
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ user: { name: "Ana Reyes", email: "ana@x.ph", company: "" }, isAdmin: false, isPaid: false }) }));
vi.mock("@/lib/session", () => ({ useSession: () => ({ endSession: async () => {} }) }));
vi.mock("@/components/notifications/NotificationBell", () => ({ NotificationBell: () => null }));
vi.mock("@/components/settings/PreferencesSettings", () => ({ PreferencesSettings: () => null }));
vi.mock("@/lib/api", () => ({ apiGet: () => new Promise(() => {}), apiPatch: vi.fn(), apiDelete: vi.fn() }));

import AppShell from "@/components/layout/AppShell";
import Dashboard from "@/pages/DashboardPage";
import FollowUps from "@/pages/FollowUps";
import Settings from "@/pages/Settings";

const html = (ui: React.ReactNode) =>
  renderToStaticMarkup(
    <ThemeProvider scopeToApp>
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter initialEntries={["/dashboard"]}>{ui}</MemoryRouter>
      </QueryClientProvider>
    </ThemeProvider>,
  );

describe("translated surfaces", () => {
  it("app shell navigation is in Filipino", () => {
    lang.current = "fil";
    const out = html(<AppShell><p>page</p></AppShell>);
    expect(out).toContain("Mga Card");
    expect(out).toContain("Palaguin");
    expect(out).not.toContain(">Grow<");
  });

  it("the sidebar says Relationship Pipeline, not CRM", () => {
    lang.current = "en";
    const out = html(<AppShell><p>page</p></AppShell>);
    expect(out).toContain("Relationship Pipeline");
    expect(out).not.toContain("CRM Pipeline");
  });

  it("dashboard header is in Filipino", () => {
    lang.current = "fil";
    const out = html(<Dashboard />);
    expect(out).toContain("Maligayang pagbabalik, Ana");
    expect(out).toContain("Ibahagi ang aking DigiCon");
  });

  it("follow-ups heading is in Filipino", () => {
    lang.current = "fil";
    const out = html(<FollowUps />);
    expect(out).toContain("Ano ang susunod kong gagawin?");
  });

  it("settings profile section is in Filipino", () => {
    lang.current = "fil";
    const out = html(<Settings />);
    expect(out).toContain("Profile at settings");
    expect(out).toContain("Buong pangalan");
    expect(out).toContain("Ano ang pampubliko, ano ang pribado");
    expect(out).toContain("I-save ang profile");
  });
});
