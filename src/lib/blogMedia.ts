// Blog images: upload to the public `blog-media` Storage bucket (admin-only writes,
// enforced by Storage RLS — see 20261218000000_blog_media_storage.sql).
import { supabase } from "@/lib/supabase";

export const BLOG_MEDIA_BUCKET = "blog-media";
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

const EXT_BY_TYPE: Record<string, string> = {
  "image/webp": "webp",
  "image/png": "png",
  "image/jpeg": "jpg",
};

/** The `accept` attribute for file pickers. */
export const IMAGE_ACCEPT = "image/webp,image/png,image/jpeg,.webp,.png,.jpg,.jpeg";

/** Some browsers leave `type` empty; fall back to the extension. */
export function imageMimeType(file: Pick<File, "name" | "type">): string | null {
  if (file.type && EXT_BY_TYPE[file.type]) return file.type;
  const ext = /\.([a-z0-9]+)$/i.exec(file.name)?.[1]?.toLowerCase();
  if (ext === "webp") return "image/webp";
  if (ext === "png") return "image/png";
  if (ext === "jpg" || ext === "jpeg") return "image/jpeg";
  return null;
}

/** Returns a reader-facing error, or null when the file can be uploaded. */
export function validateImageFile(file: Pick<File, "name" | "type" | "size">): string | null {
  if (!imageMimeType(file)) return "Use a WebP, PNG or JPG image.";
  if (file.size > MAX_IMAGE_BYTES) return "That image is larger than 5 MB. Please use a smaller one.";
  if (file.size === 0) return "That file is empty.";
  return null;
}

/**
 * Image URLs an article may reference: https anywhere, or a same-site path
 * (`/media/…`). Blocks javascript:, data:, protocol-relative and plain http.
 */
export function isSafeImageUrl(value: string): boolean {
  const url = value.trim();
  if (!url) return false;
  if (/^\/(?!\/)/.test(url)) return !/[\s"'<>]/.test(url);
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" && !parsed.username && !parsed.password && !/[\s"'<>]/.test(url);
  } catch {
    return false;
  }
}

/** `2026/12/<uuid>.webp` — dated folders keep the bucket browsable. */
export function blogImagePath(mime: string, now = new Date(), id: string = crypto.randomUUID()): string {
  const yyyy = now.getUTCFullYear();
  const mm = String(now.getUTCMonth() + 1).padStart(2, "0");
  return `${yyyy}/${mm}/${id}.${EXT_BY_TYPE[mime] ?? "img"}`;
}

/** Uploads one image and returns its public URL. Throws an Error with a readable message. */
export async function uploadBlogImage(file: File): Promise<string> {
  const problem = validateImageFile(file);
  if (problem) throw new Error(problem);
  const mime = imageMimeType(file)!;
  const path = blogImagePath(mime);

  const { error } = await supabase.storage.from(BLOG_MEDIA_BUCKET).upload(path, file, {
    contentType: mime,
    cacheControl: "31536000",
    upsert: false,
  });
  if (error) {
    const msg = error.message || "";
    if (/row-level security|not authorized|unauthorized|403/i.test(msg))
      throw new Error("You don't have permission to upload images. Your account needs the admin role.");
    if (/bucket not found/i.test(msg))
      throw new Error("Image storage isn't set up yet. Apply the blog_media_storage migration.");
    if (/mime|type/i.test(msg)) throw new Error("Use a WebP, PNG or JPG image.");
    if (/size|large/i.test(msg)) throw new Error("That image is larger than 5 MB.");
    throw new Error("Couldn't upload that image. Please try again.");
  }
  return supabase.storage.from(BLOG_MEDIA_BUCKET).getPublicUrl(path).data.publicUrl;
}
