/**
 * DigiCon authentication context.
 *
 * Supabase Auth provides the session (email + password, or Google). User, plan,
 * role and onboarding state come from the caller's `profiles` row, loaded with
 * apiGet("/auth/me") in src/lib/api.ts.
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { Session } from "@supabase/supabase-js";
import {
  supabase,
  type Profile,
  type Subscription,
} from "@/lib/supabase";
import { apiGet, appUrl } from "@/lib/api";
import { toAccountState, type AccountState, type MeResponse } from "@/lib/account";
import type { Language } from "@/lib/i18n";
import { queryClient } from "@/lib/queryClient";
import {
  classifyEmailSendError,
  classifySignUp,
  type SignUpErrorCode,
} from "@/lib/signupResult";

/**
 * Normalized user shape consumed by the application.
 * Kept inside the auth module so the build does not depend on a separate
 * @/types file that may not exist in every branch.
 */
export type AuthUser = {
  id: string;
  email: string;
  name: string;
  role: "super_admin" | "user";
  plan: "free" | "pro" | "business";
  title: string;
  company: string;
  phone: string;
  avatar_url: string;
  networking_goal: string;
  onboarded: boolean;
  website: string;
  socials: { label: string; url: string }[];
  /** End of the paid term (ISO), or null when free or open-ended. */
  plan_expires_at: string | null;
};

export type AuthContextType = {
  session: Session | null;
  profile: Profile | null;
  user: AuthUser | null;
  subscription: Subscription | null;
  plan: AccountState["plan"];
  isActiveSubscription: boolean;
  isPaid: boolean;
  isAdmin: boolean;
  loading: boolean;
  /** True when a session exists but the last /auth/me attempt failed. */
  accountError: boolean;
  signIn: (email: string, password: string) => Promise<{ error: string | null }>;
  signUp: (
    email: string,
    password: string,
    fullName: string,
    companyName: string,
  ) => Promise<{
    error: string | null;
    errorCode: SignUpErrorCode | null;
    needsEmailConfirmation: boolean;
  }>;
  /** Re-sends the sign-up confirmation email for an unconfirmed address. */
  resendConfirmation: (
    email: string,
  ) => Promise<{ error: string | null; errorCode: SignUpErrorCode | null }>;
  sendPasswordReset: (
    email: string,
  ) => Promise<{ error: string | null; errorCode: SignUpErrorCode | null }>;
  /**
   * Starts "Continue with Google". On success the browser leaves for Google and
   * comes back to /login (PKCE code in the URL), which then forwards to returnTo.
   */
  signInWithGoogle: (returnTo?: string) => Promise<{ error: string | null }>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
};

/** Upper bound for GET /auth/me before the account is treated as unavailable. */
const ME_TIMEOUT_MS = 10_000;

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [account, setAccount] = useState<AccountState>(() => toAccountState(null));
  const [sessionResolved, setSessionResolved] = useState(false);
  // User id the account state was last resolved for ("" = signed out), so
  // `loading` stays true between a session change and its /auth/me settling.
  const [resolvedFor, setResolvedFor] = useState<string | null>(null);
  const [accountError, setAccountError] = useState(false);
  const requestId = useRef(0);

  useEffect(() => {
    let active = true;

    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (!active) return;
        setSession(data.session);
      })
      .catch((cause) => {
        console.error("[DigiCon] Unable to read the auth session:", cause);
      })
      .finally(() => {
        if (active) setSessionResolved(true);
      });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next);
      setSessionResolved(true);
    });

    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  const loadAccount = useCallback(async (userId: string | undefined) => {
    const ticket = ++requestId.current;

    if (!userId) {
      setAccount(toAccountState(null));
      setAccountError(false);
      setResolvedFor("");
      return;
    }

    try {
      // A hung API must not leave the app on the loading screen: a timeout counts as
      // an account error, which shows the Retry / Sign out screen.
      const me = await apiGet<MeResponse>("/auth/me", { timeoutMs: ME_TIMEOUT_MS });
      if (ticket !== requestId.current) return;
      setAccount(toAccountState(me));
      setAccountError(false);
    } catch (cause) {
      if (ticket !== requestId.current) return;
      console.error("[DigiCon] Account load failed:", cause);
      setAccount(toAccountState(null));
      setAccountError(true);
    } finally {
      if (ticket === requestId.current) setResolvedFor(userId);
    }
  }, []);

  useEffect(() => {
    void loadAccount(session?.user?.id);
  }, [session?.user?.id, loadAccount]);

  const signIn = useCallback(async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    return { error: error?.message ?? null };
  }, []);

  const signUp = useCallback(
    async (email: string, password: string, fullName: string, companyName: string) => {
      const { data, error } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          data: {
            full_name: fullName.trim(),
            company_name: companyName.trim(),
          },
          emailRedirectTo: appUrl("/login"),
        },
      });

      return classifySignUp(data, error);
    },
    [],
  );

  const resendConfirmation = useCallback(async (email: string) => {
    const { error } = await supabase.auth.resend({
      type: "signup",
      email: email.trim(),
      options: { emailRedirectTo: appUrl("/login") },
    });
    if (!error) return { error: null, errorCode: null };
    const errorCode = classifyEmailSendError(error);
    return { error: errorCode ? null : error.message, errorCode };
  }, []);

  const sendPasswordReset = useCallback(async (email: string) => {
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: appUrl("/login?mode=reset"),
    });
    if (!error) return { error: null, errorCode: null };
    const errorCode = classifyEmailSendError(error);
    return { error: errorCode ? null : error.message, errorCode };
  }, []);

  const signInWithGoogle = useCallback(async (returnTo = "/dashboard") => {
    const back = `/login?returnTo=${encodeURIComponent(returnTo)}`;
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: appUrl(back),
        // Always show the account chooser, so a shared device can switch accounts.
        queryParams: { prompt: "select_account" },
      },
    });
    return { error: error?.message ?? null };
  }, []);

  const signOut = useCallback(async () => {
    const { error } = await supabase.auth.signOut();
    if (error) console.error("[DigiCon] Sign out failed:", error);
    // Wipe cached queries so data from the previous session does not leak
    // into the next login or into public pages.
    queryClient.clear();
    requestId.current++;
    setAccount(toAccountState(null));
    setAccountError(false);
    setResolvedFor("");
    setSession(null);
  }, []);

  const refreshProfile = useCallback(async () => {
    await loadAccount(session?.user?.id);
  }, [loadAccount, session?.user?.id]);

  const value = useMemo<AuthContextType>(
    () => ({
      session,
      profile: null,
      user: session ? account.user : null,
      subscription: null,
      plan: account.plan,
      isActiveSubscription: account.isActiveSubscription,
      isPaid: account.isPaid,
      isAdmin: account.isAdmin,
      accountError: Boolean(session) && accountError,
      loading: !sessionResolved || resolvedFor !== (session?.user?.id ?? ""),
      signIn,
      signUp,
      resendConfirmation,
      sendPasswordReset,
      signInWithGoogle,
      signOut,
      refreshProfile,
    }),
    [
      session,
      account,
      sessionResolved,
      resolvedFor,
      accountError,
      signIn,
      signUp,
      resendConfirmation,
      sendPasswordReset,
      signInWithGoogle,
      signOut,
      refreshProfile,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextType {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}

const LANGUAGE_KEY = "digicon.language";

function readStoredLanguage(): Language {
  try {
    const stored = window.localStorage.getItem(LANGUAGE_KEY);
    if (stored === "en" || stored === "fil") return stored as Language;
  } catch {
    // Storage can be unavailable (private mode); fall back to the default.
  }
  return "en";
}

export function useLanguage(): [Language, (next: Language) => void] {
  const [lang, setLangState] = useState<Language>(readStoredLanguage);

  const setLang = useCallback((next: Language) => {
    setLangState(next);
    try {
      window.localStorage.setItem(LANGUAGE_KEY, next);
    } catch {
      // Preference stays in memory for this page load.
    }
  }, []);

  return [lang, setLang];
}
