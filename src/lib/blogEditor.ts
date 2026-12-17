// Pure helpers for the visual blog editor. Articles are still stored as Markdown
// (`blog_posts.body`) so the public renderer, existing posts and imports keep working.
import { Extension } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import Image from "@tiptap/extension-image";
import { TableKit } from "@tiptap/extension-table";
import { Placeholder } from "@tiptap/extensions";
import { Markdown } from "@tiptap/markdown";

/** Tidies what the editor serialises: no `&nbsp;` filler paragraphs, at most one blank line. */
export function normalizeMarkdown(md: string): string {
  return md
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => (/^\s*(&nbsp;|\u00a0)\s*$/.test(line) ? "" : line.replace(/\s+$/, "")))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export const wordCount = (s: string) =>
  s
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/[#>*_`|[\]()-]/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;

export const readMinutes = (words: number) => Math.max(1, Math.ceil(words / 220));

/** First real paragraph as plain text, for the excerpt. */
export function plainExcerpt(body: string): string {
  const para = body
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .find((p) => p && !/^(#|>|[-*+]\s|\d+[.)]\s|\||```|---|!\[)/.test(p));
  if (!para) return "";
  const text = para.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/[*_`]/g, "").replace(/\s+/g, " ");
  if (text.length <= 200) return text;
  return text.slice(0, 197).replace(/\s+\S*$/, "") + "…";
}

/** Extensions shared by the editor and its round-trip tests. */
export function editorExtensions(placeholder = "") {
  return [
    StarterKit.configure({
      heading: { levels: [2, 3, 4] },
      link: {
        openOnClick: false,
        autolink: true,
        protocols: ["mailto", "tel"],
        HTMLAttributes: { rel: "noopener noreferrer", target: null },
      },
      // Inline code / code blocks stay available through Markdown shortcuts.
    }),
    Image.configure({ inline: false, allowBase64: false, HTMLAttributes: { class: "blog-editor-image" } }),
    TableKit.configure({ table: { resizable: false } }),
    Placeholder.configure({ placeholder }),
    Markdown,
    // Tab inside the editor must not move focus away mid-sentence.
    Extension.create({ name: "keepTab", addKeyboardShortcuts: () => ({ Tab: () => true }) }),
  ];
}
