// Where to send someone after they sign in. Protected routes put the page the
// person asked for in ?returnTo= (not router state: state does not survive the
// full-page redirect of Google sign-in), and AuthPage reads it back through
// safeReturnTo so it can only ever point inside the app.

const AUTH_PAGES = ["/login", "/signup"];

/** An in-app path to return to, or /dashboard when the value is unsafe or missing. */
export function safeReturnTo(value: string | null | undefined): string {
  if (!value) return "/dashboard";
  let decoded: string;
  try {
    decoded = decodeURIComponent(value);
  } catch {
    return "/dashboard";
  }
  // Same-origin path only: no scheme, no protocol-relative "//" and no "/\"
  // (browsers read a backslash as "/"), no control characters.
  const hasControlChar = Array.from(decoded).some((ch) => ch.charCodeAt(0) < 0x20);
  if (!value.startsWith("/") || /^\/[/\\]/.test(decoded) || decoded.includes("\\") || hasControlChar) {
    return "/dashboard";
  }
  const pathname = value.split(/[?#]/, 1)[0];
  if (AUTH_PAGES.includes(pathname)) return "/dashboard";
  return value;
}

/** The login URL for a page that needs a session. */
export function loginPath(pathname: string, search: string): string {
  if (pathname === "/" || AUTH_PAGES.includes(pathname)) return "/login";
  return `/login?returnTo=${encodeURIComponent(pathname + search)}`;
}
