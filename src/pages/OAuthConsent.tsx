import { useEffect, useState, type FormEvent } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { ArrowRight, Check, ShieldCheck, X } from "lucide-react";
import { DigiConLogo } from "@/components/brand/DigiConLogo";
import { supabase } from "@/lib/supabase";

type AuthorizationDetails = {
  authorization_id: string;
  client?: { name?: string };
  client_id?: string;
  client_name?: string;
  redirect_uri?: string;
  scope?: string | string[];
};

type RedirectResponse = { redirect_url: string };

function isRedirectResponse(value: AuthorizationDetails | RedirectResponse): value is RedirectResponse {
  return "redirect_url" in value && !("authorization_id" in value);
}

function safeConsentPath(path: string, search: string): string {
  return `${path}${search}`;
}

export default function OAuthConsent() {
  const [params] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const authorizationId = params.get("authorization_id");
  const consentPath = safeConsentPath(location.pathname, location.search);
  const [details, setDetails] = useState<AuthorizationDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    async function load() {
      if (!authorizationId) {
        setError("This authorization request is missing its authorization ID.");
        setLoading(false);
        return;
      }

      try {
        const { data: { user }, error: userError } = await supabase.auth.getUser();
        if (userError) throw userError;
        if (!user) {
          navigate(`/login?redirect=${encodeURIComponent(consentPath)}`, { replace: true });
          return;
        }

        const { data, error: detailsError } =
          await supabase.auth.oauth.getAuthorizationDetails(authorizationId);
        if (detailsError) throw detailsError;
        if (!data) throw new Error("Supabase returned no authorization details.");

        if (isRedirectResponse(data as AuthorizationDetails | RedirectResponse)) {
          window.location.replace((data as RedirectResponse).redirect_url);
          return;
        }
        if (active) setDetails(data as AuthorizationDetails);
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : "Unable to load this authorization request.");
      } finally {
        if (active) setLoading(false);
      }
    }

    void load();
    return () => { active = false; };
  }, [authorizationId, consentPath, navigate]);

  async function decide(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!authorizationId) return;
    const form = new FormData(event.currentTarget);
    const decision = form.get("decision");
    setSubmitting(true);
    setError(null);

    try {
      const result = decision === "approve"
        ? await supabase.auth.oauth.approveAuthorization(authorizationId)
        : await supabase.auth.oauth.denyAuthorization(authorizationId);
      if (result.error) throw result.error;
      if (!result.data?.redirect_url) throw new Error("Supabase did not return a redirect URL.");
      window.location.replace(result.data.redirect_url);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to complete authorization.");
      setSubmitting(false);
    }
  }

  const clientName = details?.client?.name || details?.client_name || details?.client_id || "Third-party application";
  const scopes = Array.isArray(details?.scope)
    ? details.scope
    : (details?.scope ?? "").split(" ").filter(Boolean);

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[#061126] px-4 py-12 text-white">
      <div className="pointer-events-none absolute -left-32 -top-32 h-96 w-96 rounded-full bg-cyan-500/15 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-40 -right-20 h-[30rem] w-[30rem] rounded-full bg-emerald-400/10 blur-3xl" />
      <section className="relative w-full max-w-xl animate-in fade-in slide-in-from-bottom-3 duration-500">
        <div className="mb-8 flex justify-center"><DigiConLogo /></div>
        <div className="overflow-hidden rounded-3xl border border-white/10 bg-white/[0.06] shadow-2xl shadow-black/30 backdrop-blur-2xl">
          <div className="border-b border-white/10 px-7 py-8 sm:px-9">
            <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-cyan-300/20 bg-cyan-300/10 px-3 py-1.5 text-xs font-semibold uppercase tracking-[0.18em] text-cyan-200">
              <ShieldCheck className="h-4 w-4" /> Secure authorization
            </div>
            <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Connect with confidence.</h1>
            <p className="mt-3 max-w-md text-sm leading-6 text-white/60">
              Review the access requested by this application. You remain in control of your DigiCon account.
            </p>
          </div>
          <div className="space-y-6 px-7 py-7 sm:px-9">
            {loading ? (
              <div className="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.04] p-5 text-sm text-white/70" role="status">
                <span className="h-5 w-5 animate-spin rounded-full border-2 border-cyan-300/30 border-t-cyan-300" /> Loading authorization details…
              </div>
            ) : error ? (
              <div className="rounded-2xl border border-rose-400/30 bg-rose-400/10 p-5 text-sm text-rose-100" role="alert">
                <p className="font-semibold">Authorization could not continue</p><p className="mt-1 break-words text-rose-100/80">{error}</p>
              </div>
            ) : details ? (
              <form onSubmit={decide} className="space-y-6">
                <div className="rounded-2xl border border-white/10 bg-[#0b1b35]/80 p-5">
                  <p className="text-xs font-semibold uppercase tracking-wider text-white/40">Requesting application</p>
                  <h2 className="mt-2 break-words text-xl font-semibold">{clientName}</h2>
                  <p className="mt-2 break-all text-xs leading-5 text-white/45">{details.redirect_uri || "Registered redirect destination"}</p>
                </div>
                {scopes.length > 0 && (
                  <div>
                    <h3 className="text-sm font-semibold text-white/80">Requested permissions</h3>
                    <ul className="mt-3 space-y-2">
                      {scopes.map((scope) => (
                        <li key={scope} className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/[0.035] px-4 py-3 text-sm text-white/75">
                          <Check className="h-4 w-4 shrink-0 text-emerald-300" /> {scope}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                <p className="text-xs leading-5 text-white/45">Only approve applications you recognize. You can manage connected applications and revoke access where supported.</p>
                <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
                  <button name="decision" value="deny" disabled={submitting} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-white/15 px-5 text-sm font-semibold text-white/75 transition hover:border-rose-300/40 hover:bg-rose-300/10 hover:text-white disabled:opacity-50">
                    <X className="h-4 w-4" /> Deny
                  </button>
                  <button name="decision" value="approve" disabled={submitting} className="group inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-cyan-400 to-emerald-300 px-6 text-sm font-bold text-[#041324] shadow-lg shadow-cyan-500/15 transition hover:-translate-y-0.5 hover:shadow-cyan-400/25 disabled:opacity-50">
                    {submitting ? "Processing…" : "Approve access"} <ArrowRight className="h-4 w-4 transition group-hover:translate-x-1" />
                  </button>
                </div>
              </form>
            ) : null}
          </div>
        </div>
        <p className="mt-6 text-center text-xs text-white/35">DigiCon · Your professional identity, your connections, your control.</p>
      </section>
    </main>
  );
}
