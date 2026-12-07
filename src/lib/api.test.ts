import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, apiUrl, appUrl } from "@/lib/api";

describe("apiUrl", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("is a same-origin /api path when VITE_API_BASE_URL is unset", () => {
    vi.stubEnv("VITE_API_BASE_URL", "");
    expect(apiUrl("/cards")).toBe("/api/cards");
  });

  it("prefixes the configured API origin and trims a trailing slash", () => {
    vi.stubEnv("VITE_API_BASE_URL", "https://api.example.com/");
    expect(apiUrl("/cards")).toBe("https://api.example.com/api/cards");
  });
});

describe("appUrl", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("builds an absolute URL at the site root when BASE_URL is /", () => {
    vi.stubEnv("BASE_URL", "/");
    vi.stubGlobal("window", { location: { origin: "https://app.example.com" } });
    expect(appUrl("/login")).toBe("https://app.example.com/login");
    expect(appUrl("c/jane")).toBe("https://app.example.com/c/jane");
  });

  it("keeps the deploy base path when BASE_URL is /digicon/", () => {
    vi.stubEnv("BASE_URL", "/digicon/");
    vi.stubGlobal("window", { location: { origin: "https://user.github.io" } });
    expect(appUrl("/login?mode=reset")).toBe("https://user.github.io/digicon/login?mode=reset");
    expect(appUrl("/c/jane")).toBe("https://user.github.io/digicon/c/jane");
    expect(appUrl("")).toBe("https://user.github.io/digicon/");
  });
});

describe("ApiError", () => {
  it("uses a string FastAPI detail as its message", () => {
    expect(new ApiError(400, { detail: "Unsupported origin" }).message).toBe("Unsupported origin");
  });

  it("falls back to the status when detail is not a string", () => {
    expect(new ApiError(422, { detail: [{ msg: "x" }] }).message).toBe("request failed with 422");
    expect(new ApiError(500, null).message).toBe("request failed with 500");
  });
});
