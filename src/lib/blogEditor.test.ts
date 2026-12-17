// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { Editor } from "@tiptap/core";
import { editorExtensions, normalizeMarkdown, plainExcerpt, wordCount } from "./blogEditor";

const roundTrip = (md: string) => {
  const editor = new Editor({ extensions: editorExtensions(), content: md, contentType: "markdown" });
  const out = normalizeMarkdown(editor.getMarkdown());
  editor.destroy();
  return out;
};
// Table cell padding is cosmetic; compare without it.
const canon = (md: string) => normalizeMarkdown(md).replace(/\n{2,}/g, "\n").replace(/ *\| */g, "|").replace(/\|-+/g, "|-");

describe("visual editor ↔ Markdown", () => {
  it("round-trips every construct the public renderer supports, including images", () => {
    const md = [
      "Intro **bold**, *italic* and a [link](https://digicon.asilvainnovations.com).",
      "## Section", "### Sub-section",
      "- one\n- two", "1. first\n2. second", "> A quote",
      "| A | B |\n| --- | --- |\n| c | d |",
      '![A team at an event](https://cdn.example.com/a.webp "Caption here")',
      "---", "Last paragraph.",
    ].join("\n\n");
    expect(canon(roundTrip(md))).toBe(canon(md));
  });

  it("keeps the published launch articles intact", () => {
    const sql = readFileSync("supabase/migrations/20260903000000_blog_posts_cms.sql", "utf8");
    const bodies = [...sql.matchAll(/\$md\$([\s\S]*?)\$md\$/g)].map((m) => m[1]);
    expect(bodies.length).toBeGreaterThan(0);
    for (const body of bodies) expect(canon(roundTrip(body))).toBe(canon(body));
  });
});

describe("helpers", () => {
  it("normalizeMarkdown drops filler paragraphs and extra blank lines", () => {
    expect(normalizeMarkdown("a\n\n&nbsp;\n\n\n\nb  \n")).toBe("a\n\nb");
  });
  it("plainExcerpt skips headings and images", () => {
    expect(plainExcerpt("## H\n\n![x](https://a/b.png)\n\nHello **world**.")).toBe("Hello world.");
  });
  it("wordCount ignores image markup", () => {
    expect(wordCount("![alt text here](https://a/b.png) two words")).toBe(2);
  });
});
