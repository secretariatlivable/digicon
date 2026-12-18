// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  apiPatch: vi.fn(async () => ({})),
  refreshProfile: vi.fn(async () => {}),
  setLang: vi.fn(async () => {}),
  setTheme: vi.fn(),
  auth: { isAdmin: false, user: { id: "u1", language: "en", theme: "system", notification_prefs: {} as Record<string, boolean> } },
}));
vi.mock("@/lib/api", () => ({ apiPatch: mocks.apiPatch }));
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ ...mocks.auth, refreshProfile: mocks.refreshProfile }) }));
vi.mock("@/components/theme-provider", () => ({ useTheme: () => ({ theme: "system", resolvedTheme: "dark", setTheme: mocks.setTheme }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/i18nContext", async () => {
  const { translate } = await import("@/lib/i18n");
  return { useI18n: () => ({ lang: "en", setLang: mocks.setLang, t: (k: never, v: never) => translate(k, "en", v), locale: "en-PH" }) };
});

import { PreferencesSettings } from "./PreferencesSettings";

const wrap = (ui: ReactNode) =>
  render(<QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>);

afterEach(cleanup);
beforeEach(() => {
  vi.clearAllMocks();
  mocks.auth.isAdmin = false;
  mocks.auth.user.notification_prefs = { followups: false };
});

describe("PreferencesSettings", () => {
  it("turning a category off saves it merged with the existing preferences", async () => {
    wrap(<PreferencesSettings />);
    fireEvent.click(screen.getByRole("switch", { name: "Connections" }));
    await waitFor(() =>
      expect(mocks.apiPatch).toHaveBeenCalledWith("/auth/profile", { notification_prefs: { followups: false, connections: false } }),
    );
    expect(mocks.refreshProfile).toHaveBeenCalled();
  });

  it("reflects a saved opt-out and shows billing as always on", () => {
    wrap(<PreferencesSettings />);
    expect(screen.getByRole("switch", { name: "Follow-ups" }).getAttribute("aria-checked")).toBe("false");
    const billing = screen.getByRole("switch", { name: "Billing" });
    expect(billing.getAttribute("aria-checked")).toBe("true");
    expect(billing.hasAttribute("disabled")).toBe(true);
  });

  it("admin alerts appear only for admins", () => {
    const { unmount } = wrap(<PreferencesSettings />);
    expect(screen.queryByRole("switch", { name: "Admin alerts" })).toBeNull();
    unmount();
    mocks.auth.isAdmin = true;
    wrap(<PreferencesSettings />);
    expect(screen.getByRole("switch", { name: "Admin alerts" })).toBeTruthy();
  });

  it("choosing Filipino switches the language", () => {
    wrap(<PreferencesSettings />);
    fireEvent.click(screen.getByRole("radio", { name: "Filipino" }));
    expect(mocks.setLang).toHaveBeenCalledWith("fil");
  });

  it("choosing Light applies and saves the theme", async () => {
    wrap(<PreferencesSettings />);
    fireEvent.click(screen.getByRole("radio", { name: "Light" }));
    expect(mocks.setTheme).toHaveBeenCalledWith("light");
    await waitFor(() => expect(mocks.apiPatch).toHaveBeenCalledWith("/auth/profile", { theme: "light" }));
  });
});
