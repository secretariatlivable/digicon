// Launch articles bundled with the app. They are the single source for the
// Supabase seed migration and the offline fallback used by the blog pages when
// the `blog_posts` table cannot be reached (e.g. migration not applied yet).
import fiveMinute from "./blog/five-minute-follow-up-habit.md?raw";
import impactful from "./blog/creating-impactful-digital-connections.md?raw";
import about from "./blog/about-digicon.md?raw";
import meta from "./blog/posts.json";
import type { BlogPost } from "@/types";

const BODIES: Record<string, string> = {
  "five-minute-follow-up-habit": fiveMinute,
  "creating-impactful-digital-connections": impactful,
  "about-digicon": about,
};

export const SEED_POSTS: BlogPost[] = meta.map((m) => ({
  id: `seed-${m.slug}`,
  slug: m.slug,
  title: m.title,
  excerpt: m.excerpt,
  body: (BODIES[m.slug] ?? "").trim(),
  category: m.category,
  tags: m.tags,
  cover_url: m.cover_url,
  seo_title: m.seo_title,
  seo_description: m.seo_description,
  published: true,
  created_at: m.created_at,
}));
