/**
 * localStorage helpers for widgets mounted on every route (accessibility bar, cookie
 * consent, install prompt).
 *
 * Storage can throw (site data blocked, some private modes, quota) — even just reading
 * `window.localStorage`. A throw in one of these would take down the whole app, so each
 * helper swallows the error and falls back to "nothing stored".
 */

export function readStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** Returns false when the value could not be stored (it still applies for this page load). */
export function writeStorage(key: string, value: string): boolean {
  try {
    window.localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

export function removeStorage(key: string): void {
  try {
    window.localStorage.removeItem(key);
  } catch {
    /* storage blocked — nothing to remove */
  }
}
