/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Canonical public SPA origin (+ base path) used for QR codes and wallet passes. */
  readonly VITE_PUBLIC_APP_URL?: string;
  /** "true" shows the Stripe test-card hint on checkout outside development. */
  readonly VITE_STRIPE_TEST_MODE?: string;
}
