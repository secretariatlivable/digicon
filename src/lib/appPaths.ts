// The signed-in app's top-level sections. The pre-paint script in index.html
// keeps the same list (a test checks they match): the chosen theme applies on
// these pages only; marketing pages and public cards stay dark.
export const APP_SECTIONS = [
  "dashboard", "cards", "share", "contacts", "followups", "notifications", "crm", "analytics",
  "wallet", "landing-pwa", "settings", "billing", "checkout", "payment", "admin",
] as const;

const APP_RE = new RegExp(`^/(${APP_SECTIONS.join("|")})(/|$)`);

/** A router pathname (no deploy base), e.g. "/cards/new". */
export function isAppPath(pathname: string): boolean {
  return APP_RE.test(pathname);
}

/** window.location.pathname without the deploy base ("/digicon/" on GitHub Pages). */
export function stripBase(pathname: string, base: string = import.meta.env.BASE_URL ?? "/"): string {
  const b = base.endsWith("/") ? base.slice(0, -1) : base;
  return b && pathname.startsWith(b + "/") ? pathname.slice(b.length) : pathname;
}
