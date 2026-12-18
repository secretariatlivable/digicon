// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppNotification } from "@/types";

const state = vi.hoisted(() => ({
  items: [] as AppNotification[],
  unread: 0,
  markRead: vi.fn(async () => {}),
  markAllRead: vi.fn(async () => {}),
  remove: vi.fn(async () => {}),
}));
const navigate = vi.hoisted(() => vi.fn());

vi.mock("@/hooks/useNotifications", () => ({
  useNotifications: () => ({ ...state, isLoading: false, isError: false }),
}));
vi.mock("react-router-dom", async (orig) => ({ ...(await orig<object>()), useNavigate: () => navigate }));
vi.mock("@/lib/i18nContext", async () => {
  const { translate } = await import("@/lib/i18n");
  return { useI18n: () => ({ lang: "en", t: (k: never, v: never) => translate(k, "en", v), locale: "en-PH" }) };
});

import { NotificationBell } from "./NotificationBell";
import NotificationsPage from "@/pages/Notifications";

const row = (id: string, over: Partial<AppNotification> = {}): AppNotification => ({
  id, kind: "connection.new", category: "connections", data: { name: `Person ${id}` }, title: null, body: null,
  link: `/contacts/${id}`, read_at: null, created_at: new Date().toISOString(), ...over,
});

afterEach(cleanup);
beforeEach(() => {
  vi.clearAllMocks();
  state.items = [row("a"), row("b", { read_at: new Date().toISOString(), kind: "followups.due", category: "followups", data: { count: 2 }, link: "/followups" })];
  state.unread = 1;
});

describe("NotificationBell", () => {
  it("shows the unread count in the badge and the accessible name", () => {
    render(<MemoryRouter><NotificationBell testId="bell" /></MemoryRouter>);
    expect(screen.getByTestId("bell").getAttribute("aria-label")).toBe("Notifications, 1 unread");
    expect(screen.getByTestId("bell-badge").textContent).toBe("1");
  });

  it("hides the badge and caps at 9+", () => {
    state.unread = 0;
    const { rerender } = render(<MemoryRouter><NotificationBell testId="bell" /></MemoryRouter>);
    expect(screen.queryByTestId("bell-badge")).toBeNull();
    state.unread = 42;
    rerender(<MemoryRouter><NotificationBell testId="bell" /></MemoryRouter>);
    expect(screen.getByTestId("bell-badge").textContent).toBe("9+");
  });

  it("opening a notification marks it read and navigates to its link", async () => {
    render(<MemoryRouter><NotificationBell testId="bell" /></MemoryRouter>);
    fireEvent.click(screen.getByTestId("bell"));
    fireEvent.click(await screen.findByTestId("notification-a"));
    expect(state.markRead).toHaveBeenCalledWith("a");
    expect(navigate).toHaveBeenCalledWith("/contacts/a");
  });
});

describe("external links", () => {
  it("an https announcement link opens in a new tab and still marks read", async () => {
    const open = vi.spyOn(window, "open").mockImplementation(() => null);
    state.items = [row("x", { kind: "announcement", category: "announcements", title: "New guide", body: "Read it", link: "https://example.com/guide" })];
    render(<MemoryRouter><NotificationBell testId="bell" /></MemoryRouter>);
    fireEvent.click(screen.getByTestId("bell"));
    fireEvent.click(await screen.findByTestId("notification-x"));
    expect(state.markRead).toHaveBeenCalledWith("x");
    expect(open).toHaveBeenCalledWith("https://example.com/guide", "_blank", "noopener,noreferrer");
    expect(navigate).not.toHaveBeenCalled();
    open.mockRestore();
  });

  it("other schemes are ignored", async () => {
    const open = vi.spyOn(window, "open").mockImplementation(() => null);
    state.items = [row("y", { link: "javascript:alert(1)" })];
    render(<MemoryRouter><NotificationBell testId="bell" /></MemoryRouter>);
    fireEvent.click(screen.getByTestId("bell"));
    fireEvent.click(await screen.findByTestId("notification-y"));
    expect(open).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
    open.mockRestore();
  });
});

describe("Notifications page", () => {
  it("Unread filter hides read notifications", () => {
    render(<MemoryRouter><NotificationsPage /></MemoryRouter>);
    expect(screen.getByTestId("notification-b")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Unread" }));
    expect(screen.queryByTestId("notification-b")).toBeNull();
    expect(screen.getByTestId("notification-a")).toBeTruthy();
  });

  it("category chip narrows the list", () => {
    render(<MemoryRouter><NotificationsPage /></MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: "Follow-ups" }));
    expect(screen.queryByTestId("notification-a")).toBeNull();
    expect(screen.getByTestId("notification-b")).toBeTruthy();
  });

  it("Mark all as read calls the hook and delete removes one", () => {
    render(<MemoryRouter><NotificationsPage /></MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: "Mark all as read" }));
    expect(state.markAllRead).toHaveBeenCalled();
    fireEvent.click(screen.getAllByLabelText("Delete notification")[0]);
    expect(state.remove).toHaveBeenCalledWith("a");
  });
});
