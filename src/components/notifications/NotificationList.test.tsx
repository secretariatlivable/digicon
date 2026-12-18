// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AppNotification } from "@/types";

vi.mock("@/lib/i18nContext", async () => {
  const { translate } = await import("@/lib/i18n");
  return { useI18n: () => ({ lang: "en", t: (k: never, v: never) => translate(k, "en", v), locale: "en-PH" }) };
});

import { NotificationList, groupByDay } from "./NotificationList";

afterEach(cleanup);

const now = new Date("2026-12-18T10:00:00+08:00");
const row = (id: string, over: Partial<AppNotification> = {}): AppNotification => ({
  id, kind: "connection.new", category: "connections", data: { name: "Maria Santos", company: "Acme" },
  title: null, body: null, link: "/contacts/1", read_at: null, created_at: now.toISOString(), ...over,
});

describe("NotificationList", () => {
  it("renders localized text and marks unread items", () => {
    render(<NotificationList items={[row("a"), row("b", { read_at: now.toISOString(), kind: "account.welcome", category: "account", data: {} })]} onOpen={() => {}} now={now} />);
    expect(screen.getByText("Maria Santos connected with you")).toBeTruthy();
    expect(screen.getByText("Welcome to DigiCon")).toBeTruthy();
    expect(screen.getAllByTestId("notification-unread-dot")).toHaveLength(1);
  });

  it("opening an item passes the notification to onOpen", () => {
    const onOpen = vi.fn();
    render(<NotificationList items={[row("a")]} onOpen={onOpen} now={now} />);
    fireEvent.click(screen.getByTestId("notification-a"));
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: "a" }));
  });

  it("shows a delete button only when onDelete is given", () => {
    const onDelete = vi.fn();
    const { rerender } = render(<NotificationList items={[row("a")]} onOpen={() => {}} now={now} />);
    expect(screen.queryByLabelText("Delete notification")).toBeNull();
    rerender(<NotificationList items={[row("a")]} onOpen={() => {}} onDelete={onDelete} now={now} />);
    fireEvent.click(screen.getByLabelText("Delete notification"));
    expect(onDelete).toHaveBeenCalledWith("a");
  });

  it("shows the empty state when there is nothing", () => {
    render(<NotificationList items={[]} onOpen={() => {}} now={now} />);
    expect(screen.getByText("You're all caught up")).toBeTruthy();
  });

  it("an unknown kind still renders (generic text)", () => {
    render(<NotificationList items={[row("x", { kind: "future.thing", category: "account", data: {} })]} onOpen={() => {}} now={now} />);
    expect(screen.getByText("You have a new update")).toBeTruthy();
  });
});

describe("groupByDay", () => {
  it("splits Manila-today from earlier items", () => {
    const groups = groupByDay(
      [row("t"), row("e", { created_at: "2026-12-17T15:59:00Z" }), row("t2", { created_at: "2026-12-17T16:01:00Z" })],
      now,
    );
    expect(groups.today.map((n) => n.id)).toEqual(["t", "t2"]);
    expect(groups.earlier.map((n) => n.id)).toEqual(["e"]);
  });
});
