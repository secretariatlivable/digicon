/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string;
  /** Supabase publishable key (sb_publishable_…); preferred over the anon key. */
  readonly VITE_SUPABASE_PUBLISHABLE_KEY?: string;
  /** Legacy Supabase anon key, used when no publishable key is set. */
  readonly VITE_SUPABASE_ANON_KEY?: string;
  /** Canonical public SPA origin (+ base path) used for QR codes and wallet passes. */
  readonly VITE_PUBLIC_APP_URL?: string;
  /** "true" shows the Stripe test-card hint on checkout outside development. */
  readonly VITE_STRIPE_TEST_MODE?: string;
}
