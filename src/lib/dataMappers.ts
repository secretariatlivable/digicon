// Pure translation between DigiCon's API shapes (src/types) and the Supabase
// schema (supabase/migrations). No network here, so every rule is unit-tested
// in dataMappers.test.ts.
import type { CardInput, DigitalCard, FollowUp, Relationship, RelationshipInput, Social, User } from "@/types";

/* ------------------------------------------------------------------ */
/*  Routing                                                            */
/* ------------------------------------------------------------------ */

/** matchPath("/cards/:id", "/cards/42") → { id: "42" }; null when it doesn't match. */
export function matchPath(pattern: string, path: string): Record<string, string> | null {
  const want = pattern.split("/").filter(Boolean);
  const have = path.split("/").filter(Boolean);
  if (want.length !== have.length) return null;
  const params: Record<string, string> = {};
  for (let i = 0; i < want.length; i++) {
    if (want[i].startsWith(":")) params[want[i].slice(1)] = decodeURIComponent(have[i]);
    else if (want[i] !== have[i]) return null;
  }
  return params;
}

/* ------------------------------------------------------------------ */
/*  Errors                                                             */
/* ------------------------------------------------------------------ */

/**
 * HTTP-style status for a Postgres / PostgREST error code, so pages keep
 * branching on `ApiError.status` exactly as they did against FastAPI.
 * DC402/DC404 are raised by our own SQL functions (see the cutover migration).
 */
export function statusForPgCode(code: string | undefined | null): number {
  switch (code) {
    case "DC402":
      return 402;
    case "DC404":
    case "PGRST116": // .single() found no row
      return 404;
    case "42501": // insufficient privilege / RLS violation
      return 403;
    case "28000":
    case "PGRST301": // JWT expired or invalid
      return 401;
    case "23505": // unique violation
      return 409;
    case "23502":
    case "23514": // check violation (lengths, status vocabulary, …)
    case "22023":
    case "22P02":
    case "22007":
    case "22008":
      return 422;
    default:
      return 500;
  }
}

/* ------------------------------------------------------------------ */
/*  Users                                                              */
/* ------------------------------------------------------------------ */

export type ProfileRow = {
  id: string;
  email: string;
  full_name: string | null;
  role: string | null;
  plan: string | null;
  title: string | null;
  company_name: string | null;
  phone: string | null;
  avatar_url: string | null;
  networking_goal: string | null;
  onboarded: boolean | null;
  website?: string | null;
  socials?: Social[] | null;
};

export const PROFILE_COLUMNS =
  "id, email, full_name, role, plan, title, company_name, phone, avatar_url, networking_goal, onboarded, website, socials";

export function userFromProfile(row: ProfileRow): User {
  const plan = row.plan === "pro" || row.plan === "business" ? row.plan : "free";
  return {
    id: row.id,
    email: row.email ?? "",
    name: row.full_name ?? "",
    role: row.role === "admin" ? "super_admin" : "user",
    plan,
    title: row.title ?? "",
    company: row.company_name ?? "",
    phone: row.phone ?? "",
    avatar_url: row.avatar_url ?? "",
    networking_goal: row.networking_goal ?? "",
    onboarded: Boolean(row.onboarded),
    website: row.website ?? "",
    socials: (row.socials ?? []).map((s) => ({ label: s.label ?? "", url: s.url ?? "" })),
  };
}

export type ProfilePatch = Partial<
  Pick<User, "name" | "title" | "company" | "phone" | "avatar_url" | "networking_goal" | "website" | "socials">
>;

/** Only the fields that were sent (FastAPI's exclude-None semantics). */
export function profileUpdateFromPatch(patch: ProfilePatch): Record<string, string | Social[]> {
  const columns: Record<keyof ProfilePatch, string> = {
    name: "full_name",
    title: "title",
    company: "company_name",
    phone: "phone",
    avatar_url: "avatar_url",
    networking_goal: "networking_goal",
    website: "website",
    socials: "socials",
  };
  const update: Record<string, string | Social[]> = {};
  for (const [key, column] of Object.entries(columns) as [keyof ProfilePatch, string][]) {
    const value = patch[key];
    if (key === "socials") {
      if (Array.isArray(value)) update[column] = value.map((s) => ({ label: s.label, url: s.url }));
    } else if (typeof value === "string") {
      update[column] = value;
    }
  }
  return update;
}

/* ------------------------------------------------------------------ */
/*  Profile links                                                      */
/* ------------------------------------------------------------------ */

export const MAX_PROFILE_SOCIALS = 10;

/**
 * "linkedin.com/in/x" → "https://linkedin.com/in/x". Keeps http(s) URLs, trims,
 * and returns "" for blank input. Any other scheme (javascript:, data:, …) is
 * returned unchanged so validation can reject it.
 */
export function normalizeUrl(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "";
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed) && !/^[^:/]+:\d+(\/|$)/.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

/** Mirrors the database's digicon_valid_url(): http(s), no spaces, a host. */
export function isValidUrl(value: string, max = 300): boolean {
  return value.length <= max && /^https?:\/\/[^\s/$.?#][^\s]*$/i.test(value);
}

/**
 * Cleans the Settings form's links for saving: normalizes URLs, drops empty
 * rows, and reports the first problem in words (null when all is well).
 */
export function cleanProfileLinks(
  website: string,
  socials: Social[],
): { website: string; socials: Social[]; problem: string | null } {
  const site = normalizeUrl(website);
  const links = socials
    .map((s) => ({ label: s.label.trim(), url: normalizeUrl(s.url) }))
    .filter((s) => s.label || s.url);
  let problem: string | null = null;
  if (site && !isValidUrl(site, 200)) problem = "Website must be a web address starting with http:// or https://.";
  else if (links.length > MAX_PROFILE_SOCIALS) problem = `You can add up to ${MAX_PROFILE_SOCIALS} social links.`;
  else {
    const bad = links.find((s) => !s.label || s.label.length > 40 || !s.url || !isValidUrl(s.url));
    if (bad) {
      problem = !bad.label
        ? "Give each social link a name, such as LinkedIn."
        : bad.label.length > 40
          ? "Keep each link name under 40 characters."
          : `The ${bad.label} link must be a web address starting with http:// or https://.`;
    }
  }
  return { website: site, socials: links, problem };
}

/* ------------------------------------------------------------------ */
/*  Cards                                                              */
/* ------------------------------------------------------------------ */

export const CARD_COLUMNS =
  "id, slug, views, label, template, orientation, accent_color, full_name, job_title, company, bio, phone, email, website, address, photo_url, logo_url, services, socials, booking_url, is_active";

export type CardRow = {
  id: string;
  slug: string | null;
  views: number | null;
  label: string | null;
  template: string | null;
  orientation: string | null;
  accent_color: string | null;
  full_name: string;
  job_title: string | null;
  company: string | null;
  bio: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  address: string | null;
  photo_url: string | null;
  logo_url: string | null;
  services: string[] | null;
  socials: { label: string; url: string }[] | null;
  booking_url: string | null;
  is_active: boolean | null;
};

export function cardFromRow(row: CardRow): DigitalCard {
  return {
    id: row.id,
    slug: row.slug ?? "",
    views: row.views ?? 0,
    label: row.label ?? "Primary",
    template: row.template ?? "founder",
    orientation: row.orientation === "landscape" ? "landscape" : "portrait",
    accent: row.accent_color || "#22d3ee",
    name: row.full_name ?? "",
    title: row.job_title ?? "",
    company: row.company ?? "",
    bio: row.bio ?? "",
    phone: row.phone ?? "",
    email: row.email ?? "",
    website: row.website ?? "",
    location: row.address ?? "",
    avatar_url: row.photo_url ?? "",
    logo_url: row.logo_url ?? "",
    services: row.services ?? [],
    socials: (row.socials ?? []).map((s) => ({ label: s.label ?? "", url: s.url ?? "" })),
    booking_url: row.booking_url ?? "",
    published: row.is_active ?? true,
  };
}

export function cardRowFromInput(input: CardInput): Omit<CardRow, "id" | "slug" | "views"> {
  return {
    label: input.label,
    template: input.template,
    orientation: input.orientation,
    accent_color: input.accent,
    full_name: input.name,
    job_title: input.title,
    company: input.company,
    bio: input.bio,
    phone: input.phone,
    email: input.email,
    website: input.website,
    address: input.location,
    photo_url: input.avatar_url,
    logo_url: input.logo_url,
    services: input.services,
    socials: input.socials.map((s) => ({ label: s.label, url: s.url })),
    booking_url: input.booking_url,
    is_active: input.published,
  };
}

/* ------------------------------------------------------------------ */
/*  Relationship Workspace                                             */
/* ------------------------------------------------------------------ */

const RELATIONSHIP_INPUT_KEYS: (keyof RelationshipInput)[] = [
  "name", "company", "position", "email", "phone", "website", "avatar_url", "met_at", "event",
  "date_met", "category", "tags", "interest", "status", "notes", "opportunity_value", "health",
];

/** The writable columns of a relationship, nothing else (no user_id, no source). */
export function relationshipWrite(input: Partial<RelationshipInput>): Partial<RelationshipInput> {
  const out: Record<string, unknown> = {};
  for (const key of RELATIONSHIP_INPUT_KEYS) {
    if (input[key] !== undefined) out[key] = input[key];
  }
  return out as Partial<RelationshipInput>;
}

type RelationshipRow = RelationshipInput & {
  id: string;
  source: string | null;
  last_interaction: string | null;
  next_action?: string | null;
  next_action_due?: string | null;
};

export function relationshipFromRow(row: RelationshipRow): Relationship {
  return {
    id: row.id,
    name: row.name,
    company: row.company ?? "",
    position: row.position ?? "",
    email: row.email ?? "",
    phone: row.phone ?? "",
    website: row.website ?? "",
    avatar_url: row.avatar_url ?? "",
    met_at: row.met_at ?? "",
    event: row.event ?? "",
    date_met: row.date_met ?? "",
    category: row.category ?? "Contact",
    tags: row.tags ?? [],
    interest: row.interest ?? "",
    status: row.status ?? "New",
    notes: row.notes ?? "",
    opportunity_value: Number(row.opportunity_value ?? 0),
    health: row.health ?? 70,
    source: row.source ?? "manual",
    last_interaction: row.last_interaction ?? null,
    next_action: row.next_action ?? null,
    next_action_due: row.next_action_due ?? null,
  };
}

type FollowUpRow = Omit<FollowUp, "overdue"> & { overdue: boolean | null };

export function followUpFromRow(row: FollowUpRow): FollowUp {
  return {
    id: row.id,
    relationship_id: row.relationship_id,
    title: row.title,
    kind: row.kind ?? "Task",
    due_date: row.due_date,
    notes: row.notes ?? "",
    status: row.status,
    contact_name: row.contact_name ?? "Unknown contact",
    contact_company: row.contact_company ?? "",
    overdue: Boolean(row.overdue),
  };
}

/**
 * Text for a PostgREST `or=(… ilike …)` filter. Characters that delimit the
 * filter grammar (comma, parentheses, quotes, backslash) and the wildcards are
 * dropped, so a search can never change the shape of the query.
 */
export function searchTerm(q: string): string {
  return q.replace(/[,()"'\\*%:]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
}
