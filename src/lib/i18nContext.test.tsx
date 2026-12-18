// @vitest-environment happy-dom
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({ user: null as null | { id: string; language: "en" | "fil" } }));
const apiPatch = vi.hoisted(() => vi.fn(async () => ({})));
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ user: auth.user, refreshProfile: vi.fn() }) }));
vi.mock("@/lib/api", () => ({ apiPatch }));

import { I18nProvider, useI18n } from "./i18nContext";

const wrapper = ({ children }: { children: ReactNode }) => <I18nProvider>{children}</I18nProvider>;

describe("I18nProvider", () => {
  beforeEach(() => {
    auth.user = null;
    apiPatch.mockClear();
    localStorage.clear();
    document.documentElement.lang = "en";
  });

  it("uses the signed-in user's profile language", () => {
    auth.user = { id: "u1", language: "fil" };
    const { result } = renderHook(() => useI18n(), { wrapper });
    expect(result.current.lang).toBe("fil");
    expect(result.current.t("common.save")).not.toBe("Save");
    expect(document.documentElement.lang).toBe("fil");
  });

  it("falls back to the stored choice for signed-out visitors", () => {
    localStorage.setItem("digicon.language", "fil");
    const { result } = renderHook(() => useI18n(), { wrapper });
    expect(result.current.lang).toBe("fil");
  });

  it("setLang stores the choice, updates <html lang> and saves it to the profile", async () => {
    auth.user = { id: "u1", language: "en" };
    const { result } = renderHook(() => useI18n(), { wrapper });
    await act(() => result.current.setLang("fil"));
    expect(result.current.lang).toBe("fil");
    expect(localStorage.getItem("digicon.language")).toBe("fil");
    expect(document.documentElement.lang).toBe("fil");
    expect(apiPatch).toHaveBeenCalledWith("/auth/profile", { language: "fil" });
  });

  it("does not call the API for signed-out visitors", async () => {
    const { result } = renderHook(() => useI18n(), { wrapper });
    await act(() => result.current.setLang("fil"));
    expect(apiPatch).not.toHaveBeenCalled();
  });

  it("a language chosen while signed out is carried into the account on sign-up or sign-in", async () => {
    const { result, rerender } = renderHook(() => useI18n(), { wrapper });
    await act(() => result.current.setLang("fil"));
    auth.user = { id: "u1", language: "en" }; // a new account defaults to English
    rerender();
    await waitFor(() => expect(apiPatch).toHaveBeenCalledWith("/auth/profile", { language: "fil" }));
    expect(result.current.lang).toBe("fil");
  });

  it("without a signed-out choice, the saved profile language wins", () => {
    localStorage.setItem("digicon.language", "fil"); // left over from an earlier visit
    auth.user = { id: "u1", language: "en" };
    const { result } = renderHook(() => useI18n(), { wrapper });
    expect(result.current.lang).toBe("en");
    expect(apiPatch).not.toHaveBeenCalled();
  });
});
