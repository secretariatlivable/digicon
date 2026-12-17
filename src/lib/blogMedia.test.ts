import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase", () => ({ supabase: {} }));

import { blogImagePath, imageMimeType, isSafeImageUrl, MAX_IMAGE_BYTES, validateImageFile } from "./blogMedia";

const file = (name: string, type: string, size = 1000) => ({ name, type, size });

describe("validateImageFile", () => {
  it("accepts webp, png and jpg", () => {
    expect(validateImageFile(file("a.webp", "image/webp"))).toBeNull();
    expect(validateImageFile(file("a.png", "image/png"))).toBeNull();
    expect(validateImageFile(file("a.jpg", "image/jpeg"))).toBeNull();
    expect(validateImageFile(file("a.JPEG", ""))).toBeNull();
  });
  it("rejects other formats, empty and oversized files", () => {
    expect(validateImageFile(file("a.gif", "image/gif"))).toMatch(/WebP, PNG or JPG/);
    expect(validateImageFile(file("a.svg", "image/svg+xml"))).toMatch(/WebP, PNG or JPG/);
    expect(validateImageFile(file("a.png", "image/png", MAX_IMAGE_BYTES + 1))).toMatch(/5 MB/);
    expect(validateImageFile(file("a.png", "image/png", 0))).toMatch(/empty/);
  });
  it("derives the MIME type from the extension when the browser omits it", () => {
    expect(imageMimeType(file("photo.webp", ""))).toBe("image/webp");
    expect(imageMimeType(file("photo.txt", ""))).toBeNull();
  });
});

describe("isSafeImageUrl", () => {
  it("allows https and same-site paths", () => {
    expect(isSafeImageUrl("https://cdn.example.com/a.webp")).toBe(true);
    expect(isSafeImageUrl("/media/banner.png")).toBe(true);
  });
  it("blocks unsafe schemes and shapes", () => {
    for (const bad of ["javascript:alert(1)", "data:image/png;base64,AA", "http://x.com/a.png", "//evil.com/a.png", "", "https://u:p@x.com/a.png", 'https://x.com/a.png" onerror="x'])
      expect(isSafeImageUrl(bad), bad).toBe(false);
  });
});

describe("blogImagePath", () => {
  it("uses dated folders and the right extension", () => {
    expect(blogImagePath("image/jpeg", new Date("2026-03-05T00:00:00Z"), "abc")).toBe("2026/03/abc.jpg");
    expect(blogImagePath("image/webp", new Date("2026-12-31T00:00:00Z"), "x")).toBe("2026/12/x.webp");
  });
});
