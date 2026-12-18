// The data contract between pages and src/lib/api.ts. The Supabase side is
// supabase/migrations/20261215000000_supabase_backend_cutover.sql (mapped in src/lib/dataMappers.ts).

export interface User {
  id: string;
  email: string;
  name: string;
  role: "user" | "super_admin";
  plan: "free" | "pro" | "business";
  title: string;
  company: string;
  phone: string;
  avatar_url: string;
  networking_goal: string;
  onboarded: boolean;
  /** Personal or company website (http/https), "" when unset. */
  website: string;
  /** Up to 10 social profiles, e.g. { label: "LinkedIn", url: "https://…" }. */
  socials: Social[];
  /** End of a paid term (ISO); null for free or open-ended plans. */
  plan_expires_at: string | null;
  /** Interface language (profiles.language). */
  language: "en" | "fil";
  /** Light / dark / follow the device (profiles.theme). */
  theme: ThemeChoice;
  /** Notification categories the user turned off (absent = on). */
  notification_prefs: NotificationPrefs;
}

export type ThemeChoice = "light" | "dark" | "system";

export interface Social {
  label: string;
  url: string;
}

export interface CardInput {
  label: string;
  template: string;
  orientation: "portrait" | "landscape";
  accent: string;
  name: string;
  title: string;
  company: string;
  bio: string;
  phone: string;
  email: string;
  website: string;
  location: string;
  avatar_url: string;
  logo_url: string;
  services: string[];
  socials: Social[];
  booking_url: string;
  published: boolean;
}

export interface DigitalCard extends CardInput {
  id: string;
  slug: string;
  views: number;
}

export interface PublicCardData extends DigitalCard {
  owner_plan: string;
}

export interface CardExport {
  slug: string;
  note: string;
}

export interface RelationshipInput {
  name: string;
  company: string;
  position: string;
  email: string;
  phone: string;
  website: string;
  avatar_url: string;
  met_at: string;
  event: string;
  date_met: string;
  category: string;
  tags: string[];
  interest: string;
  status: string;
  notes: string;
  opportunity_value: number;
  /** ISO 4217 code for opportunity_value (default PHP). */
  currency: string;
  /** "Their role": "", Decision-maker, Influencer, Gatekeeper or Peer. */
  decision_role: string;
  health: number;
}

/** How a connection was captured. Only the server can set `public_card`. */
export type CaptureSource = "manual" | "public_card" | "qr_scan" | "card_scan";

export interface Relationship extends RelationshipInput {
  id: string;
  source: string;
  last_interaction: string | null;
  next_action: string | null;
  next_action_due: string | null;
  /** Interactions logged in the last 90 days (feeds Strength). */
  interactions_90d: number;
  /** Of those, two-way ones: Call, Meeting, Reply received, Met in person. */
  two_way_90d: number;
}

export interface Interaction {
  id: string;
  relationship_id: string;
  kind: string;
  summary: string;
  created_at: string;
}

export interface FollowUpInput {
  relationship_id: string;
  title: string;
  kind: string;
  due_date: string;
  notes: string;
  status: "Pending" | "In Progress" | "Completed";
}

export interface FollowUp extends FollowUpInput {
  id: string;
  contact_name: string;
  contact_company: string;
  overdue: boolean;
}

export interface DashboardSummary {
  connections: number;
  new_connections_30d: number;
  active_relationships: number;
  dormant_relationships: number;
  followups_due: number;
  followups_overdue: number;
  followups_completed: number;
  opportunities: number;
  /** Mixed-currency sum, kept for older servers. Prefer opportunity_value_by_currency. */
  opportunity_value: number;
  /** Open opportunity value per ISO currency (absent on servers before 20261218030000). */
  opportunity_value_by_currency?: Record<string, number>;
  card_views: number;
  /** Average live Strength (0–100). */
  relationship_health: number;
  plan: string;
}

export interface TrendPoint {
  label: string;
  connections: number;
  followups: number;
}

export interface StatusSlice {
  status: string;
  count: number;
}

export interface EventSlice {
  event: string;
  count: number;
}

export interface BadgeItem {
  name: string;
  description: string;
  earned: boolean;
}

export interface Analytics {
  summary: DashboardSummary;
  trend: TrendPoint[];
  by_status: StatusSlice[];
  by_event: EventSlice[];
  badges: BadgeItem[];
  completion_rate: number;
  conversion_rate: number;
  insights: string[];
}

export interface BlogPostInput {
  slug?: string;
  title: string;
  excerpt: string;
  body: string;
  category: string;
  tags: string[];
  cover_url: string;
  seo_title: string;
  seo_description: string;
  published: boolean;
}

export interface BlogPost extends BlogPostInput {
  id: string;
  slug: string;
  created_at: string;
}

export interface AdminUserRow {
  id: string;
  email: string;
  name: string;
  title?: string;
  company?: string;
  role: string;
  plan: string;
  plan_expires_at?: string | null;
  onboarded: boolean;
  created_at?: string;
  cards?: number;
  card_views?: number;
  connections: number;
  captured_via_card?: number;
  followups_open?: number;
  last_active?: string | null;
  paid_total?: number;
}

export interface AdminStats {
  users: number;
  /** Paying (Pro/Business) accounts, admins excluded. */
  paid_users: number;
  admins?: number;
  onboarded_users?: number;
  /** Paying accounts that finished onboarding. */
  paid_onboarded?: number;
  new_users_30d?: number;
  pro_expiring_7d?: number;
  revenue_total?: number;
  revenue_30d?: number;
  payments_30d?: number;
  card_views?: number;
  captured_via_card?: number;
  cards: number;
  relationships: number;
  followups: number;
  posts: number;
  published_posts: number;
}

export interface Entitlement {
  feature: string;
  allowed: boolean;
  reason: string | null;
}

export interface PlanOption {
  id: string;
  label: string;
  amount: number;
  period: string;
}

export interface CheckoutResponse {
  checkout_url: string;
  session_id: string;
}

export interface PaymentStatus {
  session_id: string;
  status: string;
  payment_status: string;
}

export const RELATIONSHIP_STATUSES = [
  "New",
  "Connected",
  "Qualified",
  "Follow Up",
  "In Progress",
  "Active",
  "Partner",
  "Customer",
  "Prospect",
  "Opportunity",
  "Dormant",
] as const;

/** "Relationship type", stored in relationships.category. */
export const RELATIONSHIP_TYPES = [
  "Client",
  "Prospect client",
  "Partner",
  "Investor",
  "Mentor",
  "Talent",
  "Supplier",
  "Peer",
  "Contact",
] as const;

/** One-tap answers for "Interest / shared purpose". */
export const INTEREST_OPTIONS = [
  "Partnership",
  "Buying from me",
  "Selling to me",
  "Hiring",
  "Job seeking",
  "Investment",
  "Mentorship",
  "Referral",
  "Collaboration",
] as const;

export const CURRENCIES = ["PHP", "USD", "SGD", "MYR", "IDR", "THB", "VND", "JPY", "EUR"] as const;

/** Kinds a person can log. Call, Meeting and Reply received count as two-way. */
export const INTERACTION_KINDS = ["Note", "Call", "Meeting", "Message sent", "Reply received"] as const;

export const PIPELINE_STAGES = [
  "New",
  "Connected",
  "Qualified",
  "Follow Up",
  "Opportunity",
  "Active",
  "Partner",
] as const;

export const CARD_TEMPLATES = [
  { id: "founder", name: "Founder", hint: "Bold identity, story-first" },
  { id: "sales", name: "Sales", hint: "Contact-forward, fast to act on" },
  { id: "recruitment", name: "Recruitment", hint: "Roles and services up front" },
  { id: "company", name: "Company", hint: "Logo-led, corporate tone" },
  { id: "event", name: "Event", hint: "Built for booths and badges" },
  { id: "services", name: "Professional Services", hint: "Services and booking" },
] as const;

/* ------------------------------------------------------------------ */
/*  Notifications (table `notifications`, migration 20261218020000)    */
/* ------------------------------------------------------------------ */

export type NotificationCategory = "connections" | "followups" | "billing" | "account" | "announcements" | "admin";

/** Categories a user may turn off; billing and account are always delivered. */
export type NotificationPrefs = Partial<Record<"connections" | "followups" | "announcements" | "admin", boolean>>;

export interface AppNotification {
  id: string;
  kind: string;
  category: NotificationCategory;
  data: Record<string, unknown>;
  /** Only announcements carry stored text; everything else is rendered from kind + data. */
  title: string | null;
  body: string | null;
  link: string;
  read_at: string | null;
  created_at: string;
}

export type AnnouncementAudience = "all" | "paid" | "free";

export interface Announcement {
  id: string;
  title: string;
  body: string;
  link: string;
  audience: AnnouncementAudience;
  recipients: number;
  created_at: string;
}
