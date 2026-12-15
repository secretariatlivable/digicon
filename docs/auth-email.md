# Auth emails: sign-up confirmation, resend, password reset

Supabase Auth sends every DigiCon auth email. Nothing else in DigiCon sends email.
The code cannot fix delivery by itself: the hosted project needs the settings
below. Until they are in place, most new users get no confirmation email.

## Why sign-up emails were not arriving

1. **Built-in mailer.** Without custom SMTP, Supabase delivers auth email only
   to members of the project's organization team, at a very low hourly limit.
   Other addresses fail with `email_address_not_authorized`. Users saw that raw
   error, or nothing useful once the hourly limit was used up.
2. **Existing address.** With "Confirm email" on, signing up again with a
   registered address returns a fake user (empty `identities`), no error, and
   no email. The UI told these users to check their inbox.
3. **Rate limit.** When the hourly email limit is reached, Supabase returns
   `over_email_send_rate_limit` (429). Users saw the raw message.

The code now reports all three cases in plain language (`src/lib/signupResult.ts`) and
offers a **Resend confirmation email** button after sign-up, and after a
sign-in that fails with "Email not confirmed". Case 1 needs the steps below.

## Hosted project setup (Supabase dashboard)

1. **Authentication → Emails → SMTP Settings**: turn on custom SMTP. Use a
   provider such as Resend, Brevo, SendGrid or Amazon SES, with a sender
   address on a domain you have verified with that provider (SPF and DKIM).
   Port 465 (SSL) or 587 (STARTTLS). Supabase tests the connection when you
   save.
2. **Authentication → Rate Limits**: after you turn on custom SMTP, set the
   hourly email limit to suit expected sign-up volume.
3. **Authentication → URL Configuration**:
   - Site URL: the production SPA origin.
   - Redirect URLs: every origin the SPA is served from, with `/**`, for
     example `https://digicon.asilvainnovations.com/**` and
     `http://localhost:5173/**`. The app sends `<origin>/login` as the
     redirect. If that address is not allowed, the link opens the Site URL.
4. **Authentication → Logs**: send a test sign-up to an outside address and
   look for `mail.send` errors.

## Local development

`supabase start` captures all auth email in the local mail viewer
(http://localhost:54324). Keep the `[auth.email.smtp]` block in
`supabase/config.toml` commented out unless you are testing real delivery.

## Known limitation

The client uses the PKCE flow. Open the confirmation link in the same browser
where you signed up. If you open it in another browser or an email app's
built-in viewer, the email is still confirmed, but you are not signed in.
Sign in by hand.
