// Small, dependency-free Markdown renderer for blog articles.
// Everything is emitted as React elements (never raw HTML), so article content
// cannot inject markup or scripts. Supported: headings, paragraphs, bold,
// italic, inline code, links, images (WebP/PNG/JPG via https or same-site paths),
// bullet/numbered lists, blockquotes, tables, horizontal rules and fenced code blocks.
import { Fragment, type ReactNode } from "react";
import { Link } from "react-router-dom";

type Block =
  | { t: "h"; level: 2 | 3 | 4; text: string }
  | { t: "p"; text: string }
  | { t: "ul"; items: string[] }
  | { t: "ol"; items: string[] }
  | { t: "quote"; text: string }
  | { t: "hr" }
  | { t: "img"; alt: string; src: string; caption: string }
  | { t: "code"; text: string }
  | { t: "table"; head: string[]; rows: string[][] };

// `![alt](url)` or `![alt](url "caption")` on a line of its own.
const IMAGE_LINE = /^\s*!\[([^\]]*)\]\(([^)\s]+)(?:\s+"([^"]*)")?\)\s*$/;

const isTableSep = (l: string) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(l);
const splitRow = (l: string) =>
  l
    .trim()
    .replace(/^\||\|$/g, "")
    .split("|")
    .map((c) => c.trim());

function parseMarkdown(src: string): Block[] {
  const lines = src.replace(/\r\n?/g, "\n").split("\n");
  const out: Block[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }

    if (line.startsWith("```")) {
      const buf: string[] = [];
      i++;
      while (i < lines.length && !lines[i].startsWith("```")) buf.push(lines[i++]);
      i++;
      out.push({ t: "code", text: buf.join("\n") });
      continue;
    }

    const h = /^(#{1,4})\s+(.+?)\s*#*\s*$/.exec(line);
    if (h) {
      // The page already renders the article title as <h1>, so "#" becomes <h2>.
      const level = Math.min(4, Math.max(2, h[1].length)) as 2 | 3 | 4;
      out.push({ t: "h", level, text: h[2] });
      i++;
      continue;
    }

    const img = IMAGE_LINE.exec(line);
    if (img) {
      out.push({ t: "img", alt: img[1].trim(), src: img[2], caption: (img[3] ?? "").trim() });
      i++;
      continue;
    }

    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      out.push({ t: "hr" });
      i++;
      continue;
    }

    if (line.includes("|") && i + 1 < lines.length && isTableSep(lines[i + 1])) {
      const head = splitRow(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].includes("|") && lines[i].trim()) rows.push(splitRow(lines[i++]));
      out.push({ t: "table", head, rows });
      continue;
    }

    if (/^\s*>/.test(line)) {
      const buf: string[] = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) buf.push(lines[i++].replace(/^\s*>\s?/, ""));
      out.push({ t: "quote", text: buf.join(" ").trim() });
      continue;
    }

    if (/^\s*[-*+]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) items.push(lines[i++].replace(/^\s*[-*+]\s+/, ""));
      out.push({ t: "ul", items });
      continue;
    }

    if (/^\s*\d+[.)]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) items.push(lines[i++].replace(/^\s*\d+[.)]\s+/, ""));
      out.push({ t: "ol", items });
      continue;
    }

    const buf: string[] = [line.trim()];
    i++;
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^(#{1,4}\s|```|\s*>|\s*[-*+]\s+|\s*\d+[.)]\s+)/.test(lines[i]) &&
      !IMAGE_LINE.test(lines[i]) &&
      !(lines[i].includes("|") && i + 1 < lines.length && isTableSep(lines[i + 1]))
    ) {
      buf.push(lines[i++].trim());
    }
    out.push({ t: "p", text: buf.join(" ") });
  }
  return out;
}

const SAFE_URL = /^(https?:\/\/|mailto:|tel:|\/(?!\/)|#)/i;
// Images load without a click, so they must be https (or same-site) — never http, data: or javascript:.
export const SAFE_IMAGE_URL = /^(https:\/\/[^\s"'<>]+|\/(?!\/)[^\s"'<>]*)$/i;

function ArticleImage({ src, alt, caption }: { src: string; alt: string; caption?: string }) {
  if (!SAFE_IMAGE_URL.test(src)) return null;
  return (
    <figure className="!my-8">
      <img src={src} alt={alt} loading="lazy" decoding="async" referrerPolicy="no-referrer"
        className="mx-auto h-auto max-h-[36rem] w-full rounded-xl border border-border/60 object-contain" />
      {caption && <figcaption className="dense mt-2 text-center text-sm text-muted-foreground">{caption}</figcaption>}
    </figure>
  );
}

function Inline({ text }: { text: string }): ReactNode {
  const re = /(!\[[^\]]*\]\([^)\s]+\)|\*\*[^*]+\*\*|__[^_]+__|\*[^*\s][^*]*\*|_[^_\s][^_]*_|`[^`]+`|\[[^\]]+\]\([^)\s]+\))/g;
  const parts = text.split(re).filter((p) => p !== "");
  return (
    <>
      {parts.map((part, idx) => {
        if (/^\*\*[^*]+\*\*$|^__[^_]+__$/.test(part))
          return <strong key={idx} className="font-semibold text-foreground"><Inline text={part.slice(2, -2)} /></strong>;
        if (/^\*[^*\s][^*]*\*$|^_[^_\s][^_]*_$/.test(part))
          return <em key={idx}><Inline text={part.slice(1, -1)} /></em>;
        if (/^`[^`]+`$/.test(part))
          return <code key={idx} className="rounded bg-muted px-1.5 py-0.5 text-[0.9em]">{part.slice(1, -1)}</code>;
        const inlineImg = /^!\[([^\]]*)\]\(([^)\s]+)\)$/.exec(part);
        if (inlineImg) {
          return SAFE_IMAGE_URL.test(inlineImg[2]) ? (
            <img key={idx} src={inlineImg[2]} alt={inlineImg[1]} loading="lazy" decoding="async" referrerPolicy="no-referrer"
              className="inline-block h-auto max-h-80 max-w-full rounded-lg align-middle" />
          ) : null;
        }
        const link = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(part);
        if (link) {
          const [, label, href] = link;
          if (!SAFE_URL.test(href)) return <Fragment key={idx}>{label}</Fragment>;
          const cls = "font-medium text-sky underline-offset-2 hover:underline";
          return href.startsWith("/") ? (
            <Link key={idx} to={href} className={cls}>{label}</Link>
          ) : (
            <a key={idx} href={href} className={cls} target={href.startsWith("#") ? undefined : "_blank"} rel="noreferrer noopener">{label}</a>
          );
        }
        return <Fragment key={idx}>{part}</Fragment>;
      })}
    </>
  );
}

export function Markdown({ source, className = "" }: { source: string; className?: string }) {
  const blocks = parseMarkdown(source);
  return (
    <div className={`space-y-5 ${className}`}>
      {blocks.map((b, idx) => {
        switch (b.t) {
          case "h":
            return b.level === 2 ? (
              <h2 key={idx} className="font-heading !mt-10 text-2xl font-bold text-foreground"><Inline text={b.text} /></h2>
            ) : b.level === 3 ? (
              <h3 key={idx} className="font-heading !mt-8 text-xl font-semibold text-foreground"><Inline text={b.text} /></h3>
            ) : (
              <h4 key={idx} className="font-heading !mt-6 text-lg font-semibold text-foreground"><Inline text={b.text} /></h4>
            );
          case "p":
            return <p key={idx}><Inline text={b.text} /></p>;
          case "ul":
            return (
              <ul key={idx} className="list-disc space-y-2 pl-6">
                {b.items.map((it, j) => <li key={j}><Inline text={it} /></li>)}
              </ul>
            );
          case "ol":
            return (
              <ol key={idx} className="list-decimal space-y-2 pl-6">
                {b.items.map((it, j) => <li key={j}><Inline text={it} /></li>)}
              </ol>
            );
          case "quote":
            return (
              <blockquote key={idx} className="border-l-4 border-sky/60 bg-muted/40 py-2 pl-4 pr-3 italic text-muted-foreground">
                <Inline text={b.text} />
              </blockquote>
            );
          case "img":
            return <ArticleImage key={idx} src={b.src} alt={b.alt} caption={b.caption} />;
          case "hr":
            return <hr key={idx} className="border-border/60" />;
          case "code":
            return (
              <pre key={idx} className="overflow-x-auto rounded-lg bg-muted p-4 text-sm"><code>{b.text}</code></pre>
            );
          case "table":
            return (
              <div key={idx} className="overflow-x-auto rounded-lg border border-border/60">
                <table className="w-full min-w-[32rem] border-collapse text-left text-sm">
                  <thead className="bg-muted/60">
                    <tr>{b.head.map((c, j) => <th key={j} className="px-3 py-2 font-semibold"><Inline text={c} /></th>)}</tr>
                  </thead>
                  <tbody>
                    {b.rows.map((r, j) => (
                      <tr key={j} className="border-t border-border/60">
                        {r.map((c, k) => <td key={k} className="px-3 py-2 align-top"><Inline text={c} /></td>)}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
        }
      })}
    </div>
  );
}
