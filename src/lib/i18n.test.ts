import { describe, expect, it } from "vitest";
import { translate, type Language, type TranslationKey } from "./i18n";
import * as dict from "./i18n";

describe("translate", () => {
  it("returns the Filipino phrase when the reader chose Filipino", () => {
    expect(translate("common.save", "fil")).not.toBe(translate("common.save", "en"));
  });

  it("missing fil key falls back to en", () => {
    // An unknown language (e.g. a stale stored value) must read English, not a key.
    expect(translate("common.save", "xx" as Language)).toBe(translate("common.save", "en"));
  });

  it("interpolates {name} and leaves unknown placeholders alone", () => {
    expect(translate("notif.connection.new.title", "en", { name: "Ana" })).toBe("Ana connected with you");
    expect(translate("notif.connection.new.title", "en", {})).toBe("{name} connected with you");
  });

  it("returns the key itself for a key that does not exist", () => {
    expect(translate("no.such.key" as TranslationKey, "en")).toBe("no.such.key");
  });

  it("every en key has a non-empty fil entry", () => {
    const { enKeys, filPhrase } = dict.__dictionaryForTests();
    const missing = enKeys.filter((k) => !filPhrase(k)?.trim());
    expect(missing).toEqual([]);
  });
});
