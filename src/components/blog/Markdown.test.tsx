import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { Markdown } from "./Markdown";

const html = (src: string) => renderToStaticMarkup(<MemoryRouter><Markdown source={src} /></MemoryRouter>);

describe("Markdown images", () => {
  it("renders a block image with alt text and caption", () => {
    const out = html('Intro\n\n![Team at expo](https://cdn.example.com/a.webp "At the expo")\n\nAfter');
    expect(out).toContain('<img src="https://cdn.example.com/a.webp" alt="Team at expo"');
    expect(out).toContain("<figcaption");
    expect(out).toContain("At the expo");
    expect(out).toContain("<p>After</p>");
  });
  it("renders same-site image paths", () => {
    expect(html("![Banner](/media/banner.png)")).toContain('src="/media/banner.png"');
  });
  it("drops unsafe image URLs", () => {
    for (const bad of ["javascript:alert(1)", "data:image/png;base64,AAAA", "http://x.com/a.png", "//evil.com/a.png"]) {
      expect(html(`![x](${bad})`)).not.toContain("<img");
      expect(html(`text ![x](${bad}) more`)).not.toContain("<img");
    }
  });
  it("still renders links next to inline images", () => {
    const out = html("See ![icon](https://a.com/i.png) and [docs](https://a.com/d).");
    expect(out).toContain('src="https://a.com/i.png"');
    expect(out).toContain('href="https://a.com/d"');
  });
});
