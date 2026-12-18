// @vitest-environment happy-dom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ThemeProvider, ThemeProfileSync, ThemedArea, useTheme } from "./theme-provider";

let darkOS = true;
const listeners = new Set<() => void>();
function installMatchMedia() {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    get matches() { return query.includes("dark") ? darkOS : false; },
    media: query,
    addEventListener: (_: string, fn: () => void) => listeners.add(fn),
    removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
  })) as unknown as typeof window.matchMedia;
}

let api: ReturnType<typeof useTheme>;
function Probe() { api = useTheme(); return null; }
const html = () => document.documentElement;

beforeEach(() => {
  darkOS = true;
  listeners.clear();
  localStorage.clear();
  html().className = "";
  document.head.innerHTML = '<meta name="theme-color" content="#000000">';
  installMatchMedia();
});
afterEach(cleanup);

describe("ThemeProvider", () => {
  it("stored theme applied on mount", () => {
    localStorage.setItem("digicon-theme", "light");
    render(<ThemeProvider><Probe /></ThemeProvider>);
    expect(html().classList.contains("light")).toBe(true);
    expect(html().classList.contains("dark")).toBe(false);
  });

  it("system theme follows matchMedia change", () => {
    render(<ThemeProvider><Probe /></ThemeProvider>);
    expect(html().classList.contains("dark")).toBe(true);
    darkOS = false;
    act(() => listeners.forEach((fn) => fn()));
    expect(html().classList.contains("light")).toBe(true);
  });

  it("setTheme persists and toggles html class", () => {
    render(<ThemeProvider><Probe /></ThemeProvider>);
    act(() => api.setTheme("light"));
    expect(localStorage.getItem("digicon-theme")).toBe("light");
    expect(html().classList.contains("light")).toBe(true);
    expect(html().style.colorScheme).toBe("light");
  });

  it("sets the browser bar to the DigiCon colours", () => {
    render(<ThemeProvider><Probe /></ThemeProvider>);
    expect(document.querySelector('meta[name="theme-color"]')?.getAttribute("content")).toBe("#050b1c");
    act(() => api.setTheme("light"));
    expect(document.querySelector('meta[name="theme-color"]')?.getAttribute("content")).toBe("#f5f8ff");
  });
});

describe("theme scope", () => {
  it("public pages stay dark even when light is chosen", () => {
    localStorage.setItem("digicon-theme", "light");
    render(<ThemeProvider scopeToApp><Probe /></ThemeProvider>);
    expect(html().classList.contains("dark")).toBe(true);
    expect(api.resolvedTheme).toBe("light");
    expect(api.appliedTheme).toBe("dark");
  });

  it("inside the signed-in app the chosen theme applies, and leaving restores dark", () => {
    localStorage.setItem("digicon-theme", "light");
    const { rerender } = render(<ThemeProvider scopeToApp><ThemedArea><Probe /></ThemedArea></ThemeProvider>);
    expect(html().classList.contains("light")).toBe(true);
    rerender(<ThemeProvider scopeToApp><Probe /></ThemeProvider>);
    expect(html().classList.contains("dark")).toBe(true);
  });
});

describe("ThemeProfileSync", () => {
  it("applies the profile's saved theme once when it differs from this device", () => {
    const { rerender } = render(<ThemeProvider><ThemeProfileSync theme="light" /><Probe /></ThemeProvider>);
    expect(api.theme).toBe("light");
    act(() => api.setTheme("dark"));
    rerender(<ThemeProvider><ThemeProfileSync theme="light" /><Probe /></ThemeProvider>);
    expect(api.theme).toBe("dark");
  });

  it("does nothing while signed out", () => {
    render(<ThemeProvider><ThemeProfileSync theme={undefined} /><Probe /></ThemeProvider>);
    expect(api.theme).toBe("system");
  });
});
