/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Origin of the FastAPI backend when it is not served from the SPA's own origin. */
  readonly VITE_API_BASE_URL?: string;
  /** "true" shows the Stripe test-card hint on checkout outside development. */
  readonly VITE_STRIPE_TEST_MODE?: string;
}
