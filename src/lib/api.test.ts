import { afterEach, describe, expect, it, vi } from "vitest";
import { apiUrl } from "@/lib/api";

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
