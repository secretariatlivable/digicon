/**
 * DigiCon authentication context.
 *
 * Supabase Auth is the browser session provider only. User, plan, role and
 * onboarding state come from the backend's GET /api/auth/me, which receives the
 * Supabase access token through src/lib/api.ts.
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
import { apiGet } from "@/lib/api";
import { toAccountState, type AccountState, type MeResponse } from "@/lib/account";
import type { Language } from "@/lib/i18n";
import { queryClient } from "@/lib/queryClient";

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
  signIn: (email: string, password: string) => Promise<{ error: string | null }>;
  signUp: (
    email: string,
    password: string,
    fullName: string,
    companyName: string,
  ) => Promise<{ error: string | null; needsEmailConfirmation: boolean }>;
  sendPasswordReset: (email: string) => Promise<{ error: string | null }>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
};

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [account, setAccount] = useState<AccountState>(() => toAccountState(null));
  const [sessionResolved, setSessionResolved] = useState(false);
  // User id the account state was last resolved for ("" = signed out), so
  // `loading` stays true between a session change and its /auth/me settling.
  const [resolvedFor, setResolvedFor] = useState<string | null>(null);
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
      setResolvedFor("");
      return;
    }

    try {
      const me = await apiGet<MeResponse>("/auth/me");
      if (ticket !== requestId.current) return;
      setAccount(toAccountState(me));
    } catch (cause) {
      if (ticket !== requestId.current) return;
      console.error("[DigiCon] Account load failed:", cause);
      setAccount(toAccountState(null));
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
          emailRedirectTo: `${window.location.origin}/login`,
        },
      });

      if (error) return { error: error.message, needsEmailConfirmation: false };

      return {
        error: null,
        needsEmailConfirmation: Boolean(data.user && !data.session),
      };
    },
    [],
  );

  const sendPasswordReset = useCallback(async (email: string) => {
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${window.location.origin}/login?mode=reset`,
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
      loading: !sessionResolved || resolvedFor !== (session?.user?.id ?? ""),
      signIn,
      signUp,
      sendPasswordReset,
      signOut,
      refreshProfile,
    }),
    [
      session,
      account,
      sessionResolved,
      resolvedFor,
      signIn,
      signUp,
      sendPasswordReset,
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

export function useLanguage(): [Language, (next: Language) => void] {
  const { profile, refreshProfile } = useAuth();
  const [localLang, setLocalLang] = useState<Language>("en");

  useEffect(() => {
    if (profile?.language) setLocalLang(profile.language as Language);
  }, [profile?.language]);

  const setLang = useCallback(
    (next: Language) => {
      setLocalLang(next);
      if (!profile) return;

      void supabase
        .from("profiles")
        .update({ language: next, updated_at: new Date().toISOString() })
        .eq("id", profile.id)
        .then(({ error }) => {
          if (error) {
            console.error("[DigiCon] Language preference not saved:", error);
            return;
          }
          void refreshProfile();
        });
    },
    [profile, refreshProfile],
  );

  return [localLang, setLang];
}
