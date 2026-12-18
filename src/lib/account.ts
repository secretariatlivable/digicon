/**
 * Account state derived from apiGet("/auth/me") (the caller's `profiles` row).
 *
 * Plan and role are server-owned columns: users cannot change them. Type-only imports keep this module free of runtime
 * dependencies so it can be unit-tested in a plain node environment.
 */

import type { AuthUser } from "@/lib/auth";
import type { PlanId } from "@/lib/supabase";
import type { NotificationPrefs, ThemeChoice } from "@/types";

export type MeResponse = {
  id: string;
  email: string;
  name: string;
  role: string;
  plan: string;
  title: string;
  company: string;
  phone: string;
  avatar_url: string;
  networking_goal: string;
  onboarded: boolean;
  /** Optional so older payloads (and tests) without links still map. */
  website?: string;
  socials?: { label: string; url: string }[];
  plan_expires_at?: string | null;
  language?: "en" | "fil";
  theme?: ThemeChoice;
  notification_prefs?: NotificationPrefs;
};

export type AccountState = {
  user: AuthUser | null;
  plan: PlanId;
  isPaid: boolean;
  isActiveSubscription: boolean;
  isAdmin: boolean;
};

export function toAccountState(me: MeResponse | null): AccountState {
  if (!me) {
    return {
      user: null,
      plan: "startup",
      isPaid: false,
      isActiveSubscription: false,
      isAdmin: false,
    };
  }

  const apiPlan: AuthUser["plan"] =
    me.plan === "pro" || me.plan === "business" ? me.plan : "free";
  const isPaid = apiPlan !== "free";
  const isAdmin = me.role === "super_admin";

  // Interim mapping from API plans to the frontend plan ids; flagged in docs.
  const plan: PlanId =
    apiPlan === "pro" ? "growth" : apiPlan === "business" ? "enterprise" : "startup";

  return {
    user: {
      id: me.id,
      email: me.email,
      name: me.name,
      role: isAdmin ? "super_admin" : "user",
      plan: apiPlan,
      title: me.title,
      company: me.company,
      phone: me.phone,
      avatar_url: me.avatar_url,
      networking_goal: me.networking_goal,
      onboarded: me.onboarded,
      website: me.website ?? "",
      socials: me.socials ?? [],
      plan_expires_at: me.plan_expires_at ?? null,
      language: me.language ?? "en",
      theme: me.theme ?? "system",
      notification_prefs: me.notification_prefs ?? {},
    },
    plan,
    isPaid,
    isActiveSubscription: isPaid,
    isAdmin,
  };
}

export type GuardState = {
  loading: boolean;
  hasSession: boolean;
  hasUser: boolean;
  accountError: boolean;
  /** True when the user has not finished onboarding and is not on /onboarding. */
  needsOnboarding?: boolean;
  adminOnly?: boolean;
  isAdmin?: boolean;
};

export type GuardDecision =
  | "loading"
  | "login"
  | "degraded"
  | "onboarding"
  | "forbidden"
  | "allow";

/** Pure decision for the Protected route wrapper. */
export function guardDecision(s: GuardState): GuardDecision {
  if (s.loading) return "loading";
  if (!s.hasUser) return s.hasSession && s.accountError ? "degraded" : "login";
  if (s.needsOnboarding) return "onboarding";
  if (s.adminOnly && !s.isAdmin) return "forbidden";
  return "allow";
}
