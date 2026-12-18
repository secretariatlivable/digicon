import { describe, expect, it } from "vitest";
import { classifyQr, findDuplicate, mergeScanned, parseMecard, parseVcard, phoneKey } from "@/lib/scanParse";

const HOSTS = ["digicon.asilvainnovations.com", "localhost"];

describe("classifyQr", () => {
  it("recognises a DigiCon card link, with or without a base path", () => {
    expect(classifyQr("https://digicon.asilvainnovations.com/c/maria-santos", HOSTS)).toEqual({
      kind: "digicon",
      slug: "maria-santos",
    });
    expect(classifyQr("https://localhost/digicon/c/abc%20d?x=1", HOSTS)).toEqual({ kind: "digicon", slug: "abc d" });
  });

  it("treats other links as a website, never as a DigiCon card", () => {
    expect(classifyQr("https://evil.example/c/maria", HOSTS)).toEqual({
      kind: "fields",
      fields: { website: "https://evil.example/c/maria" },
    });
  });

  it("reads mailto and tel", () => {
    expect(classifyQr("mailto:ana@acme.ph?subject=hi", HOSTS)).toEqual({ kind: "fields", fields: { email: "ana@acme.ph" } });
    expect(classifyQr("TEL:+63 917 123 4567", HOSTS)).toEqual({ kind: "fields", fields: { phone: "+63 917 123 4567" } });
  });

  it("puts unknown text in notes", () => {
    expect(classifyQr("  hello booth 12 ", HOSTS)).toEqual({ kind: "fields", fields: { notes: "hello booth 12" } });
  });

  it("dispatches vCard and MECARD", () => {
    expect(classifyQr("BEGIN:VCARD\nVERSION:3.0\nFN:Ana Cruz\nEND:VCARD", HOSTS)).toEqual({
      kind: "fields",
      fields: { name: "Ana Cruz" },
    });
    expect(classifyQr("MECARD:N:Cruz,Ana;;", HOSTS)).toEqual({ kind: "fields", fields: { name: "Ana Cruz" } });
  });
});

describe("parseVcard", () => {
  it("reads the common fields, unfolding and unescaping", () => {
    const vcard = [
      "BEGIN:VCARD",
      "VERSION:3.0",
      "N:Santos;Maria;;;",
      "FN:Maria Santos",
      "ORG:Bayanihan Foods\\, Inc.;Sales",
      "TITLE:Head of Partner",
      " ships",
      "TEL;TYPE=CELL:+63 917 000 1111",
      "TEL;TYPE=WORK:+63 2 8888 0000",
      "item1.EMAIL;TYPE=INTERNET:maria@bayanihan.ph",
      "URL:https://bayanihan.ph",
      "END:VCARD",
    ].join("\r\n");
    expect(parseVcard(vcard)).toEqual({
      name: "Maria Santos",
      company: "Bayanihan Foods, Inc.",
      position: "Head of Partnerships",
      phone: "+63 917 000 1111",
      email: "maria@bayanihan.ph",
      website: "https://bayanihan.ph",
    });
  });

  it("falls back to N when FN is missing, and decodes quoted-printable 2.1", () => {
    expect(parseVcard("BEGIN:VCARD\nVERSION:2.1\nN:Reyes;Jose\nTITLE;ENCODING=QUOTED-PRINTABLE:Direktor=20ng IT\nEND:VCARD")).toEqual({
      name: "Jose Reyes",
      position: "Direktor ng IT",
    });
  });
});

describe("parseMecard", () => {
  it("reads N, TEL, EMAIL, URL, ORG and escaped separators", () => {
    expect(parseMecard("MECARD:N:Lim,Grace;ORG:Lim\\; Co;TEL:09171234567;EMAIL:grace@lim.co;URL:lim.co;NOTE:met at expo;;")).toEqual({
      name: "Grace Lim",
      company: "Lim; Co",
      phone: "09171234567",
      email: "grace@lim.co",
      website: "lim.co",
      notes: "met at expo",
    });
  });
});

describe("duplicates", () => {
  const network = [
    { id: "1", name: "Maria Santos", email: "Maria@Bayanihan.ph", phone: "+63 917 000 1111" },
    { id: "2", name: "Jose Reyes", email: "", phone: "(02) 8888-0000" },
  ];

  it("normalises phones to their last ten digits", () => {
    expect(phoneKey("+63 917 000 1111")).toBe("9170001111");
    expect(phoneKey("0917-000-1111")).toBe("9170001111");
    expect(phoneKey("12")).toBe("");
  });

  it("matches by email (any case) or phone", () => {
    expect(findDuplicate(network, { email: "maria@bayanihan.ph", phone: "" })?.id).toBe("1");
    expect(findDuplicate(network, { email: "", phone: "09170001111" })?.id).toBe("1");
    expect(findDuplicate(network, { email: "new@x.co", phone: "" })).toBeNull();
    expect(findDuplicate(network, { email: "", phone: "" })).toBeNull();
  });

  it("merges only the non-empty scanned fields over the existing record", () => {
    expect(mergeScanned({ name: "Maria", company: "Old", phone: "1" }, { company: "New", phone: "" })).toEqual({
      name: "Maria",
      company: "New",
      phone: "1",
    });
  });
});
