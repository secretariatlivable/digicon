/*
  # Blog covers: stop pointing at an unowned domain

  1. Overview
     The launch articles were seeded with cover_url = https://digicon.ph/DigiCon_Banner.png.
     DigiCon does not serve that domain, so the images 404 (or, worse, could be served by
     whoever registers it). The same banner ships with the app at /DigiCon_Banner.png.

  2. Changes
     - Rewrites that one URL to the same-site path. Covers set to anything else are untouched.

  3. Security
     No schema or policy changes. Idempotent.
*/

UPDATE public.blog_posts
   SET cover_url = '/DigiCon_Banner.png'
 WHERE cover_url = 'https://digicon.ph/DigiCon_Banner.png';
