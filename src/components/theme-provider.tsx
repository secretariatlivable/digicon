/**
 * DigiCon Theme Provider
 *
 * Features:
 * - System preference detection (prefers-color-scheme)
 * - localStorage persistence
 * - Profile sync via Supabase
 * - No-flash on load (avoids FOUC)
 * - Reduced motion & transparency support
 */

import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, useCallback, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { isAppPath, stripBase } from '@/lib/appPaths';

export type Theme = 'dark' | 'light' | 'system';

interface ThemeProviderProps {
  children: ReactNode;
  defaultTheme?: Theme;
  storageKey?: string;
  /**
   * When set, the chosen theme applies only on signed-in app pages (decided
   * from the address, like the pre-paint script in index.html, so a reload
   * never flashes dark while the session loads). Everywhere else <html> stays
   * dark: the marketing pages and public cards keep the DigiCon brand look.
   * <ThemeRouteScope> inside the router keeps it in step with navigation.
   */
  scopeToApp?: boolean;
}

interface ThemeContextValue {
  theme: Theme;
  resolvedTheme: 'dark' | 'light';
  /** What the page shows right now (public pages are always dark). */
  appliedTheme: 'dark' | 'light';
  setTheme: (theme: Theme) => void;
  toggleTheme: () => void;
  /** Used by <ThemeRouteScope> with the router's pathname. */
  setPathname: (pathname: string) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

const STORAGE_KEY = 'digicon-theme';
const CLASS_DARK = 'dark';
const CLASS_LIGHT = 'light';
const THEME_COLOR_DARK = '#050b1c';
const THEME_COLOR_LIGHT = '#f5f8ff';

function getSystemTheme(): 'dark' | 'light' {
  if (typeof window === 'undefined') return 'dark';
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function getInitialTheme(): Theme {
  if (typeof window === 'undefined') return 'system';
  try {
    const stored = localStorage.getItem(STORAGE_KEY) as Theme | null;
    if (stored && ['dark', 'light', 'system'].includes(stored)) return stored;
  } catch {
    // localStorage may be disabled
  }
  return 'system';
}

export function ThemeProvider({
  children,
  defaultTheme = 'system',
  storageKey = STORAGE_KEY,
  scopeToApp = false,
}: ThemeProviderProps) {
  const [theme, setThemeState] = useState<Theme>(() => getInitialTheme() ?? defaultTheme);
  const [resolvedTheme, setResolvedTheme] = useState<'dark' | 'light'>('dark');
  const [appliedTheme, setAppliedTheme] = useState<'dark' | 'light'>('dark');
  const [inApp, setInApp] = useState(() =>
    typeof window === 'undefined' ? false : isAppPath(stripBase(window.location.pathname)),
  );
  const themeRef = useRef(theme);
  themeRef.current = theme;
  const inScope = !scopeToApp || inApp;
  const inScopeRef = useRef(inScope);
  inScopeRef.current = inScope;

  // Apply theme to DOM immediately
  const applyTheme = useCallback((nextTheme: Theme) => {
    const root = document.documentElement;
    const resolved = nextTheme === 'system' ? getSystemTheme() : nextTheme;
    const applied = inScopeRef.current ? resolved : CLASS_DARK;

    root.classList.remove(CLASS_DARK, CLASS_LIGHT);
    root.classList.add(applied);
    // Native controls (scrollbars, date pickers) follow the theme too.
    root.style.colorScheme = applied;
    setResolvedTheme(resolved);
    setAppliedTheme(applied);

    // Sync meta theme-color for mobile browsers (the DigiCon navy / light surface).
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', applied === 'dark' ? THEME_COLOR_DARK : THEME_COLOR_LIGHT);
    }
  }, []);

  // Entering or leaving the signed-in app re-applies the theme.
  useEffect(() => {
    applyTheme(themeRef.current);
  }, [inScope, applyTheme]);

  const setPathname = useCallback((pathname: string) => setInApp(isAppPath(pathname)), []);

  // Initialize on mount
  useEffect(() => {
    applyTheme(theme);
  }, [theme, applyTheme]);

  // Listen for system changes
  useEffect(() => {
    if (theme !== 'system') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = () => applyTheme('system');
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, [theme, applyTheme]);

  const setTheme = useCallback(
    (next: Theme) => {
      setThemeState(next);
      try {
        localStorage.setItem(storageKey, next);
      } catch {
        /* ignore */
      }
      applyTheme(next);
    },
    [storageKey, applyTheme]
  );

  const toggleTheme = useCallback(() => {
    setTheme(resolvedTheme === 'dark' ? 'light' : 'dark');
  }, [resolvedTheme, setTheme]);

  return (
    <ThemeContext.Provider value={{ theme, resolvedTheme, appliedTheme, setTheme, toggleTheme, setPathname }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used within a ThemeProvider');
  return ctx;
}

/**
 * Applies the theme saved on the signed-in user's profile, once per sign-in,
 * so the choice follows them to a new device. After that, this device's
 * choice wins (Settings saves both).
 */
export function ThemeProfileSync({ theme }: { theme: Theme | undefined }) {
  const { theme: current, setTheme } = useTheme();
  const applied = useRef<Theme | undefined>(undefined);
  useEffect(() => {
    if (!theme || applied.current === theme) return;
    applied.current = theme;
    if (theme !== current) setTheme(theme);
  }, [theme, current, setTheme]);
  return null;
}

/** Keeps the theme scope in step with navigation. Render once inside the router. */
export function ThemeRouteScope() {
  const { pathname } = useLocation();
  const { setPathname } = useTheme();
  // Before paint, so a client-side navigation never shows the wrong theme.
  useLayoutEffect(() => setPathname(pathname), [pathname, setPathname]);
  return null;
}
