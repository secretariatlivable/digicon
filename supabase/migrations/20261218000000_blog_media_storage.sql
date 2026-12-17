/*
  # Blog media storage

  1. Overview
     The Blog CMS now lets super admins upload article and cover images instead of
     pasting Markdown. Images live in a public Storage bucket so published articles
     can show them to anyone.

  2. New bucket
     - `blog-media` (public read), 5 MB per file, WebP / PNG / JPEG only.
     - Objects are stored as `<yyyy>/<mm>/<uuid>.<ext>`.

  3. Security
     - Anyone may READ objects in `blog-media` (articles are public).
     - Only admins (`public.digicon_is_admin()`) may INSERT, UPDATE or DELETE.
     - The MIME allowlist and size limit are enforced by Storage itself, not only by the UI.

  4. Idempotent: safe to re-run.
*/

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'blog-media', 'blog-media', true, 5242880,
  ARRAY['image/webp', 'image/png', 'image/jpeg']
)
ON CONFLICT (id) DO UPDATE
  SET public             = true,
      file_size_limit    = 5242880,
      allowed_mime_types = ARRAY['image/webp', 'image/png', 'image/jpeg'];

DROP POLICY IF EXISTS "blog_media_public_read" ON storage.objects;
CREATE POLICY "blog_media_public_read" ON storage.objects FOR SELECT
  TO anon, authenticated
  USING (bucket_id = 'blog-media');

DROP POLICY IF EXISTS "blog_media_admin_insert" ON storage.objects;
CREATE POLICY "blog_media_admin_insert" ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (bucket_id = 'blog-media' AND public.digicon_is_admin());

DROP POLICY IF EXISTS "blog_media_admin_update" ON storage.objects;
CREATE POLICY "blog_media_admin_update" ON storage.objects FOR UPDATE
  TO authenticated
  USING (bucket_id = 'blog-media' AND public.digicon_is_admin())
  WITH CHECK (bucket_id = 'blog-media' AND public.digicon_is_admin());

DROP POLICY IF EXISTS "blog_media_admin_delete" ON storage.objects;
CREATE POLICY "blog_media_admin_delete" ON storage.objects FOR DELETE
  TO authenticated
  USING (bucket_id = 'blog-media' AND public.digicon_is_admin());
