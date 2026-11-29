// Blog data layer on Supabase (`public.blog_posts`).
// Public reads only ever see published rows (enforced by RLS); admin writes are
// enforced by RLS too, so the UI checks are a convenience, not the security boundary.
import { supabase } from "@/lib/supabase";
import { SEED_POSTS } from "@/content/blogSeed";
import type { BlogPost, BlogPostInput } from "@/types";

const COLUMNS =
  "id, slug, title, excerpt, body, category, tags, cover_url, seo_title, seo_description, published, published_at, created_at";

type Row = Omit<BlogPost, "created_at"> & { published_at: string | null; created_at: string };

const toPost = (r: Row): BlogPost => ({
  id: r.id,
  slug: r.slug,
  title: r.title,
  excerpt: r.excerpt ?? "",
  body: r.body ?? "",
  category: r.category ?? "",
  tags: r.tags ?? [],
  cover_url: r.cover_url ?? "",
  seo_title: r.seo_title ?? "",
  seo_description: r.seo_description ?? "",
  published: r.published,
  // The date readers see is the publication date when there is one.
  created_at: r.published_at ?? r.created_at,
});

export function slugify(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/g, "");
}

export function isValidSlug(slug: string): boolean {
  return /^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug);
}

/** Published posts, newest first. Falls back to the bundled launch articles only if the query fails. */
export async function listPublishedPosts(): Promise<BlogPost[]> {
  const { data, error } = await supabase
    .from("blog_posts")
    .select(COLUMNS)
    .eq("published", true)
    .order("published_at", { ascending: false, nullsFirst: false });

  if (error) {
    console.warn("[DigiCon] blog_posts unavailable, showing bundled articles:", error.message);
    return SEED_POSTS;
  }
  return (data as Row[]).map(toPost);
}

export async function getPublishedPost(slug: string): Promise<BlogPost> {
  const { data, error } = await supabase
    .from("blog_posts")
    .select(COLUMNS)
    .eq("slug", slug)
    .eq("published", true)
    .maybeSingle();

  if (error) {
    const seed = SEED_POSTS.find((p) => p.slug === slug);
    if (seed) return seed;
    throw error;
  }
  if (!data) throw new Error("not-found");
  return toPost(data as Row);
}

/* ------------------------------ admin ------------------------------ */

export async function adminListPosts(): Promise<BlogPost[]> {
  const { data, error } = await supabase
    .from("blog_posts")
    .select(COLUMNS)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return (data as Row[]).map(toPost);
}

const payload = (p: BlogPostInput & { slug: string }) => ({
  slug: p.slug,
  title: p.title.trim(),
  excerpt: p.excerpt.trim(),
  body: p.body,
  category: p.category.trim() || "Networking",
  tags: p.tags,
  cover_url: p.cover_url.trim(),
  seo_title: p.seo_title.trim(),
  seo_description: p.seo_description.trim(),
  published: p.published,
});

export async function adminSavePost(id: string | null, input: BlogPostInput & { slug: string }): Promise<BlogPost> {
  if (!isValidSlug(input.slug)) throw new Error("The URL slug may only contain lowercase letters, numbers and hyphens.");
  const body = payload(input);
  const q = id
    ? supabase.from("blog_posts").update(body).eq("id", id)
    : supabase.from("blog_posts").insert(body);
  const { data, error } = await q.select(COLUMNS).single();
  if (error) {
    if (error.code === "23505") throw new Error("Another article already uses that URL slug.");
    if (error.code === "42501") throw new Error("You don't have permission to publish. Your account needs the admin role.");
    throw error;
  }
  return toPost(data as Row);
}

export async function adminSetPublished(id: string, published: boolean): Promise<void> {
  const { error } = await supabase.from("blog_posts").update({ published }).eq("id", id);
  if (error) throw error;
}

export async function adminDeletePost(id: string): Promise<void> {
  const { error } = await supabase.from("blog_posts").delete().eq("id", id);
  if (error) throw error;
}
