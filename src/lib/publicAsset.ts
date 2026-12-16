/**
 * URL for a file in public/, including the deploy base path (/digicon/ on
 * GitHub Pages, / elsewhere). Vite rewrites asset URLs in index.html and CSS,
 * but not string paths in components, so every "/brand/…"-style path in JSX
 * goes through this.
 */
export function publicAsset(path: string): string {
  if (/^[a-z][a-z0-9+.-]*:/i.test(path)) return path;
  const base = (import.meta.env.BASE_URL || "/").replace(/\/+$/, "");
  return `${base}/${path.replace(/^\/+/, "")}`;
}
