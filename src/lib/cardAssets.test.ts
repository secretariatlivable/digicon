import { afterEach, describe, expect, it, vi } from "vitest";
import { publicCardUrl, vcardFileName, vcardHref, vcardText } from "@/lib/cardAssets";
import { qrCodeDataUrl } from "@/lib/cardQr";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("publicCardUrl", () => {
  it("prefers the canonical VITE_PUBLIC_APP_URL", () => {
    vi.stubEnv("VITE_PUBLIC_APP_URL", "https://digicon.asilvainnovations.com/");
    expect(publicCardUrl("ana-reyes")).toBe("https://digicon.asilvainnovations.com/c/ana-reyes");
  });

  it("falls back to the current deploy", () => {
    vi.stubEnv("VITE_PUBLIC_APP_URL", "");
    vi.stubEnv("BASE_URL", "/");
    vi.stubGlobal("window", { location: { origin: "https://preview.example.com" } });
    expect(publicCardUrl("ana")).toBe("https://preview.example.com/c/ana");
  });
});

describe("qrCodeDataUrl", () => {
  it("returns an image data URL", () => {
    vi.stubEnv("VITE_PUBLIC_APP_URL", "https://digicon.asilvainnovations.com");
    expect(qrCodeDataUrl("ana-reyes")).toMatch(/^data:image\/gif;base64,/);
  });
});

describe("vCard", () => {
  const card = { name: "Reyes, Ana", title: "Founder; CEO", company: "Reyes Foods", phone: "+63917",
    email: "ana@reyes.ph", website: "https://reyes.ph", slug: "ana-reyes" };

  it("escapes separators so fields don't spill", () => {
    const text = vcardText(card);
    expect(text).toContain("FN:Reyes\\, Ana");
    expect(text).toContain("TITLE:Founder\\; CEO");
    expect(text.startsWith("BEGIN:VCARD\r\nVERSION:3.0")).toBe(true);
  });

  it("is downloadable as a .vcf", () => {
    expect(vcardHref(card)).toMatch(/^data:text\/vcard;charset=utf-8,BEGIN%3AVCARD/);
    expect(vcardFileName(card)).toBe("ana-reyes.vcf");
  });
});
