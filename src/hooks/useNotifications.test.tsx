// @vitest-environment happy-dom
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AppNotification } from "@/types";

const lib = vi.hoisted(() => ({
  listNotifications: vi.fn(),
  unreadCount: vi.fn(),
  markRead: vi.fn(async () => {}),
  markAllRead: vi.fn(async () => 1),
  deleteNotification: vi.fn(async () => {}),
  subscribeNotifications: vi.fn(),
}));
const toast = vi.hoisted(() => vi.fn());
vi.mock("@/lib/notifications", () => lib);
vi.mock("sonner", () => ({ toast }));
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ user: { id: "u1" } }) }));
vi.mock("@/lib/i18nContext", async () => {
  const { translate } = await import("@/lib/i18n");
  return { useI18n: () => ({ lang: "en", t: (k: never, v: never) => translate(k, "en", v), locale: "en-PH" }) };
});

import { NotificationsProvider, useNotifications } from "./useNotifications";

const row = (id: string, over: Partial<AppNotification> = {}): AppNotification => ({
  id, kind: "connection.new", category: "connections", data: { name: "Maria" }, title: null, body: null,
  link: "/contacts/1", read_at: null, created_at: new Date().toISOString(), ...over,
});

let onInsert: (n: AppNotification) => void = () => {};
let onStatus: (s: string) => void = () => {};

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <NotificationsProvider>{children}</NotificationsProvider>
    </QueryClientProvider>
  );
  return renderHook(() => useNotifications(), { wrapper });
}

describe("useNotifications", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    document.title = "DigiCon";
    lib.listNotifications.mockResolvedValue([row("a", { read_at: "2026-12-18T00:00:00Z" })]);
    lib.unreadCount.mockResolvedValue(2);
    lib.subscribeNotifications.mockImplementation((_uid, insert, status) => {
      onInsert = insert;
      onStatus = status;
      return () => {};
    });
  });

  it("loads the list and the unread count, and shows the count in the tab title", async () => {
    const { result } = setup();
    await waitFor(() => expect(result.current.unread).toBe(2));
    expect(result.current.items.map((n) => n.id)).toEqual(["a"]);
    expect(document.title).toBe("(2) DigiCon");
  });

  it("refetches unread count when the channel re-subscribes", async () => {
    const { result } = setup();
    await waitFor(() => expect(result.current.unread).toBe(2));
    lib.unreadCount.mockResolvedValue(5);
    act(() => onStatus("SUBSCRIBED"));
    await waitFor(() => expect(result.current.unread).toBe(5));
  });

  it("insert event prepends and increments unread, with a toast", async () => {
    const { result } = setup();
    await waitFor(() => expect(result.current.unread).toBe(2));
    act(() => onInsert(row("b", { data: { name: "Pedro" } })));
    await waitFor(() => expect(result.current.items[0].id).toBe("b"));
    expect(result.current.unread).toBe(3);
    expect(toast).toHaveBeenCalledWith("Pedro connected with you", expect.anything());
  });

  it("ignores a duplicate insert of a notification it already has", async () => {
    const { result } = setup();
    await waitFor(() => expect(result.current.unread).toBe(2));
    act(() => onInsert(row("b")));
    act(() => onInsert(row("b")));
    await waitFor(() => expect(result.current.items.filter((n) => n.id === "b")).toHaveLength(1));
    expect(result.current.unread).toBe(3);
  });

  it("markAllRead zeroes unread optimistically", async () => {
    lib.listNotifications.mockResolvedValue([row("a"), row("c")]);
    const { result } = setup();
    await waitFor(() => expect(result.current.unread).toBe(2));
    let pending: Promise<void> = Promise.resolve();
    act(() => { pending = result.current.markAllRead(); });
    // Optimistic: zero before the server call resolves.
    await waitFor(() => expect(result.current.unread).toBe(0));
    expect(result.current.items.every((n) => n.read_at)).toBe(true);
    await act(() => pending);
    expect(lib.markAllRead).toHaveBeenCalled();
  });

  it("markRead marks one item and lowers the count", async () => {
    lib.listNotifications.mockResolvedValue([row("a"), row("c")]);
    const { result } = setup();
    await waitFor(() => expect(result.current.unread).toBe(2));
    await act(() => result.current.markRead("a"));
    await waitFor(() => expect(result.current.items.find((n) => n.id === "a")?.read_at).toBeTruthy());
    expect(result.current.unread).toBe(1);
  });
});
