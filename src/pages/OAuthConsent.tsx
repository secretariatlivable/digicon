import { useEffect, useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { Check, ShieldCheck, X } from "lucide-react";
import { DigiConLogo } from "@/components/brand/DigiConLogo";
import { LoadingState } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { loginPath } from "@/lib/returnTo";
import { supabase } from "@/lib/supabase";

/**
 * "Sign in with DigiCon": the consent screen of Supabase's OAuth 2.1 server.
 *
 * Supabase sends the person here with ?authorization_id=… after another app
 * asks to sign them in (endpoints in docs/oauth-provider.md). They sign in to
 * DigiCon if needed, see which app is asking and for what, and approve or
 * deny. Supabase then returns the redirect URL to send them back to that app.
 *
 * Set the authorization path to /oauth/consent in Dashboard → Authentication
 * → OAuth Server for this page to be used.
 */

type Details = {
  authorization_id: string;
  client?: { name?: string; client_name?: string; uri?: string; client_uri?: string };
  client_id?: string;
  client_name?: string;
  redirect_uri?: string;
  scope?: string | string[];
};

/** What each OAuth scope gives the other app, in plain words. */
const SCOPE_TEXT: Record<string, string> = {
  openid: "Confirm that you are signed in to DigiCon",
  email: "See your email address",
  profile: "See your name and profile photo",
  phone: "See your phone number",
};

export function consentScopes(scope: Details["scope"]): string[] {
  const list = Array.isArray(scope) ? scope : (scope ?? "").split(/\s+/);
  return Array.from(new Set(list.map((s) => s.trim()).filter(Boolean))).map((s) => SCOPE_TEXT[s] ?? `Access: ${s}`);
}

export function consentClientName(details: Details | null): string {
  return (
    details?.client?.name ||
    details?.client?.client_name ||
    details?.client_name ||
    details?.client_id ||
    "An application"
  );
}

export default function OAuthConsent() {
  const [params] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const authorizationId = params.get("authorization_id");
  const [details, setDetails] = useState<Details | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState<"approve" | "deny" | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      if (!authorizationId) {
        setError("This sign-in request is incomplete (no authorization ID). Go back to the app and try again.");
        setLoading(false);
        return;
      }
      try {
        const {
          data: { session },
        } = await supabase.auth.getSession();
        if (!session) {
          // Sign in first, then come straight back here with the same request.
          navigate(loginPath(location.pathname, location.search), { replace: true });
          return;
        }
        const { data, error: detailsError } = await supabase.auth.oauth.getAuthorizationDetails(authorizationId);
        if (detailsError) throw detailsError;
        if (!data) throw new Error("No details were returned for this request.");
        // Already approved earlier: Supabase answers with where to go next.
        if ("redirect_url" in data && !("authorization_id" in data)) {
          window.location.replace((data as { redirect_url: string }).redirect_url);
          return;
        }
        if (active) setDetails(data as Details);
      } catch (cause) {
        console.error("[DigiCon] OAuth consent could not load", cause);
        if (active) setError("This sign-in request could not be loaded. It may have expired; go back to the app and try again.");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [authorizationId, location.pathname, location.search, navigate]);

  async function decide(choice: "approve" | "deny") {
    if (!authorizationId) return;
    setSubmitting(choice);
    setError(null);
    try {
      const result =
        choice === "approve"
          ? await supabase.auth.oauth.approveAuthorization(authorizationId)
          : await supabase.auth.oauth.denyAuthorization(authorizationId);
      if (result.error) throw result.error;
      const redirectUrl = result.data?.redirect_url;
      if (!redirectUrl) throw new Error("No redirect URL was returned.");
      window.location.replace(redirectUrl);
    } catch (cause) {
      console.error("[DigiCon] OAuth consent decision failed", cause);
      setError("That didn't go through. Please try again.");
      setSubmitting(null);
    }
  }

  const appName = consentClientName(details);
  const scopes = consentScopes(details?.scope);

  return (
    <main className="mx-auto flex min-h-screen max-w-lg flex-col justify-center px-4 py-10">
      <div className="mb-6 flex justify-center">
        <DigiConLogo to="/" />
      </div>
      <section className="glass animate-rise rounded-2xl p-6" aria-labelledby="consent-heading" data-testid="oauth-consent">
        <p className="label-caps inline-flex items-center gap-1.5">
          <ShieldCheck className="h-4 w-4 text-accent" aria-hidden /> Sign in with DigiCon
        </p>

        {loading && <LoadingState label="Loading this sign-in request…" testId="oauth-consent-loading" />}

        {!loading && error && (
          <div role="alert" className="mt-4 rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm" data-testid="oauth-consent-error">
            {error}
          </div>
        )}

        {!loading && details && (
          <>
            <h1 id="consent-heading" className="mt-3 font-heading text-2xl font-extrabold">
              {appName} wants to use your DigiCon account
            </h1>
            {details.redirect_uri && (
              <p className="dense mt-1 break-all text-xs text-muted-foreground">You will return to {details.redirect_uri}</p>
            )}
            {scopes.length > 0 && (
              <>
                <h2 className="mt-5 text-sm font-medium">It will be able to:</h2>
                <ul className="mt-2 space-y-2" data-testid="oauth-consent-scopes">
                  {scopes.map((text) => (
                    <li key={text} className="glass-soft flex items-center gap-2 rounded-lg px-3 py-2 text-sm">
                      <Check className="h-4 w-4 shrink-0 text-accent" aria-hidden /> {text}
                    </li>
                  ))}
                </ul>
              </>
            )}
            <p className="dense mt-4 text-xs text-muted-foreground">
              It will not see your connections, notes or follow-ups. Only approve apps you recognise.
            </p>
            <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button
                type="button"
                variant="outline"
                disabled={submitting !== null}
                onClick={() => decide("deny")}
                data-testid="oauth-consent-deny"
              >
                <X className="mr-1.5 h-4 w-4" aria-hidden /> {submitting === "deny" ? "Declining…" : "Deny"}
              </Button>
              <Button type="button" disabled={submitting !== null} onClick={() => decide("approve")} data-testid="oauth-consent-approve">
                {submitting === "approve" ? "Approving…" : `Allow ${appName}`}
              </Button>
            </div>
          </>
        )}
      </section>
    </main>
  );
}
