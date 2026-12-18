import { describe, expect, it } from "vitest";
import { CARD_PHOTO_MAX_EDGE, fitWithin } from "@/lib/imageCapture";

describe("fitWithin", () => {
  it("shrinks the longest edge to the limit and keeps the aspect ratio", () => {
    expect(fitWithin(4032, 3024, CARD_PHOTO_MAX_EDGE)).toEqual({ width: 1600, height: 1200 });
    expect(fitWithin(3024, 4032, CARD_PHOTO_MAX_EDGE)).toEqual({ width: 1200, height: 1600 });
  });

  it("leaves small or empty images alone", () => {
    expect(fitWithin(800, 600, CARD_PHOTO_MAX_EDGE)).toEqual({ width: 800, height: 600 });
    expect(fitWithin(0, 0, CARD_PHOTO_MAX_EDGE)).toEqual({ width: 0, height: 0 });
  });
});
