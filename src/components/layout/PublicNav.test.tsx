// The public site header lists its links in the order Alvin set (Dec 2026).
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth", () => ({ useAuth: () => ({ user: null, session: null, isAdmin: false, loading: false }) }));

const { PublicLayout } = await import("@/components/layout/Layouts");

describe("public header navigation", () => {
  it("is ordered Blog, Use Cases, Resources, About, Pricing, FAQ, Contact Us", () => {
    const html = renderToStaticMarkup(
      <MemoryRouter initialEntries={["/"]}>
        <PublicLayout><p>page</p></PublicLayout>
      </MemoryRouter>,
    );
    const nav = html.slice(html.indexOf('aria-label="Site navigation"'));
    const ids = [...nav.matchAll(/data-testid="public-nav-([a-z-]+)"/g)].map((m) => m[1]).slice(0, 7);
    expect(ids).toEqual(["blog", "use-cases", "resources", "about", "pricing", "faq", "contact-us"]);
    expect(nav).toContain('href="/support#contact"');
  });
});
