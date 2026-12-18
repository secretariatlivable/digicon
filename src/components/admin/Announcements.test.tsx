// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const lib = vi.hoisted(() => ({
  announce: vi.fn(async () => 12),
  listAnnouncements: vi.fn(async () => []),
  runDailyNotifications: vi.fn(async () => ({ "followups.due": 3 })),
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("@/lib/notifications", () => lib);
vi.mock("sonner", () => ({ toast }));

import { AdminAnnouncements } from "./Announcements";

const wrap = () => render(<QueryClientProvider client={new QueryClient()}><AdminAnnouncements /></QueryClientProvider>);

afterEach(cleanup);
beforeEach(() => {
  vi.clearAllMocks();
  window.confirm = vi.fn(() => true);
});

describe("AdminAnnouncements", () => {
  it("the send button stays disabled until there is a title", () => {
    wrap();
    const send = screen.getByTestId("announce-send") as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "  " } });
    expect(send.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "New feature" } });
    expect(send.disabled).toBe(false);
  });

  it("sends to everyone by default and reports the recipient count", async () => {
    wrap();
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "New feature" } });
    fireEvent.change(screen.getByLabelText("Message"), { target: { value: "Wallet passes now scan." } });
    fireEvent.click(screen.getByTestId("announce-send"));
    await waitFor(() => expect(lib.announce).toHaveBeenCalledWith("New feature", "Wallet passes now scan.", "", "all"));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith(expect.stringContaining("12")));
  });

  it("rejects a link that isn't a same-site path or https", () => {
    wrap();
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Hi" } });
    fireEvent.change(screen.getByLabelText("Link (optional)"), { target: { value: "javascript:alert(1)" } });
    expect((screen.getByTestId("announce-send") as HTMLButtonElement).disabled).toBe(true);
  });

  it("can run the daily notifications now", async () => {
    wrap();
    fireEvent.click(screen.getByTestId("announce-run-daily"));
    await waitFor(() => expect(lib.runDailyNotifications).toHaveBeenCalled());
  });

  it("asks before sending, names the audience, and sends nothing if cancelled", async () => {
    const confirm = vi.fn(() => false);
    window.confirm = confirm;
    wrap();
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Maintenance tonight" } });
    fireEvent.click(screen.getByTestId("announce-send"));
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining("everyone"));
    await new Promise((r) => setTimeout(r, 20));
    expect(lib.announce).not.toHaveBeenCalled();
  });
});
