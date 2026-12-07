/**
 * Account state derived from the backend's GET /api/auth/me.
 *
 * The API owns user, plan, role and onboarding. Supabase is used for the
 * browser session only. Type-only imports keep this module free of runtime
 * dependencies so it can be unit-tested in a plain node environment.
 */

import type { AuthUser } from "@/lib/auth";
import type { PlanId } from "@/lib/supabase";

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
    },
    plan,
    isPaid,
    isActiveSubscription: isPaid,
    isAdmin,
  };
}
