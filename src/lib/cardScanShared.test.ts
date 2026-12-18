import { describe, expect, it } from "vitest";
import {
  MONTHLY_SCAN_LIMIT,
  ScanInputError,
  buildScanRequest,
  extractFields,
  manilaMonthStart,
  monthlyLimit,
  parseLimit,
  validateImage,
} from "../../supabase/functions/_shared/cardScan";

const B64 = "A".repeat(400);

describe("validateImage", () => {
  it("accepts base64 JPEG, with or without a data-URL prefix", () => {
    expect(validateImage(B64, "image/jpeg").bytes).toBe(300);
    expect(validateImage(`data:image/jpeg;base64,${B64}`, "image/jpeg").data).toBe(B64);
  });

  it("rejects other types, junk and oversized photos", () => {
    expect(() => validateImage(B64, "image/gif")).toThrow(ScanInputError);
    expect(() => validateImage("not base64 at all!!".repeat(10), "image/png")).toThrow(/could not be read/);
    expect(() => validateImage("A".repeat(3_000_000), "image/jpeg")).toThrow(/too large/);
    expect(() => validateImage(undefined, "image/jpeg")).toThrow(/No photo/);
  });
});

describe("quota", () => {
  it("starts the month in Manila time", () => {
    // 2026-12-31 20:00 UTC is already 1 January in Manila.
    expect(manilaMonthStart(new Date("2026-12-31T20:00:00Z"))).toBe("2026-12-31T16:00:00.000Z");
    expect(manilaMonthStart(new Date("2026-12-18T02:00:00Z"))).toBe("2026-11-30T16:00:00.000Z");
  });

  it("gives paid plans the larger limit", () => {
    expect(monthlyLimit(false)).toBe(MONTHLY_SCAN_LIMIT.free);
    expect(monthlyLimit(true)).toBe(MONTHLY_SCAN_LIMIT.paid);
  });

  it("takes limits from configuration, ignoring junk and capping typos", () => {
    expect(monthlyLimit(false, { free: "25" })).toBe(25);
    expect(monthlyLimit(true, { paid: " 1000 " })).toBe(1000);
    expect(monthlyLimit(false, { free: "0" })).toBe(0);
    expect(parseLimit("ten", 10)).toBe(10);
    expect(parseLimit("-5", 10)).toBe(10);
    expect(parseLimit("", 10)).toBe(10);
    expect(parseLimit("999999999", 10)).toBe(10_000);
  });
});

describe("buildScanRequest", () => {
  it("forces one structured tool call with the image", () => {
    const req = buildScanRequest("claude-haiku-5-5", "image/jpeg", B64) as {
      tool_choice: { name: string };
      messages: { content: { type: string; source?: { data: string } }[] }[];
    };
    expect(req.tool_choice.name).toBe("record_card");
    expect(req.messages[0].content[0].source?.data).toBe(B64);
  });
});

describe("extractFields", () => {
  it("cleans and validates the model's fields", () => {
    const fields = extractFields({
      content: [
        { type: "text", text: "ignored" },
        {
          type: "tool_use",
          name: "record_card",
          input: {
            name: "  Maria   Santos ",
            position: "Head of Partnerships",
            company: "Bayanihan Foods, Inc.",
            email: "MARIA@Bayanihan.PH",
            phone: "+63 917 000 1111",
            website: "bayanihan.ph",
            address: "",
          },
        },
      ],
    });
    expect(fields).toEqual({
      name: "Maria Santos",
      position: "Head of Partnerships",
      company: "Bayanihan Foods, Inc.",
      email: "maria@bayanihan.ph",
      phone: "+63 917 000 1111",
      website: "https://bayanihan.ph",
    });
  });

  it("drops invalid emails and survives odd responses", () => {
    expect(extractFields({ content: [{ type: "tool_use", name: "record_card", input: { email: "nope" } }] })).toEqual({});
    expect(extractFields(null)).toEqual({});
    expect(extractFields({ content: "x" })).toEqual({});
  });
});
