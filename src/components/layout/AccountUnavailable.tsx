import { useState } from "react";
import { ErrorState } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth";

/**
 * Shown when a Supabase session exists but the backend account (GET /auth/me) could not be
 * loaded or timed out. Offers Retry (re-runs /auth/me) and Sign out so the user is never stuck.
 */
export function AccountUnavailable() {
  const { refreshProfile, signOut } = useAuth();
  const [retrying, setRetrying] = useState(false);

  const retry = async () => {
    setRetrying(true);
    try {
      await refreshProfile();
    } finally {
      setRetrying(false);
    }
  };

  return (
    <div className="min-h-screen px-4 pb-24 pt-24">
      <div className="mx-auto max-w-md space-y-4">
        <ErrorState
          label="We couldn't load your account. Check your connection and try again."
          testId="auth-degraded"
        />
        <div className="flex gap-3">
          <Button onClick={() => void retry()} disabled={retrying} data-testid="auth-degraded-retry">
            {retrying ? "Retrying…" : "Retry"}
          </Button>
          <Button variant="outline" onClick={() => void signOut()} data-testid="auth-degraded-signout">
            Sign out
          </Button>
        </div>
      </div>
    </div>
  );
}
