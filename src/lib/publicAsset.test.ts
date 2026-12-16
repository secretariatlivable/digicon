import { afterEach, describe, expect, it, vi } from "vitest";
import { publicAsset } from "@/lib/publicAsset";

afterEach(() => vi.unstubAllEnvs());

describe("publicAsset", () => {
  it("leaves root deploys alone", () => {
    vi.stubEnv("BASE_URL", "/");
    expect(publicAsset("/brand/connect.webp")).toBe("/brand/connect.webp");
  });

  it("prefixes the GitHub Pages base path", () => {
    vi.stubEnv("BASE_URL", "/digicon/");
    expect(publicAsset("/brand/connect.webp")).toBe("/digicon/brand/connect.webp");
    expect(publicAsset("media/hero-loop.mp4")).toBe("/digicon/media/hero-loop.mp4");
  });

  it("does not touch absolute URLs", () => {
    vi.stubEnv("BASE_URL", "/digicon/");
    expect(publicAsset("https://cdn.example.com/a.png")).toBe("https://cdn.example.com/a.png");
  });
});
