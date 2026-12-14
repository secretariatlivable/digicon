/**
 * Interprets Supabase `auth.signUp()` results so the UI never tells someone to
 * check an inbox that will receive nothing.
 *
 * Three silent or opaque failure modes are surfaced here:
 *  - Address already registered: with email confirmation on, Supabase returns a
 *    placeholder user whose `identities` array is empty, no error, and sends NO
 *    email (anti-enumeration behaviour). With confirmation off it returns a
 *    "User already registered" error instead.
 *  - Email rate limit: the built-in mailer allows only a few emails per hour;
 *    Supabase answers 429 / `over_email_send_rate_limit`.
 *  - Delivery failure: the built-in mailer refuses addresses outside the
 *    project's team ("Email address not authorized"), and a misconfigured
 *    custom SMTP provider makes Supabase answer "Error sending confirmation
 *    email" (500).
 *
 * Pure and framework-free so it can be unit tested.
 */
import type { Session, User } from "@supabase/supabase-js";

export type SignUpErrorCode = "account_exists" | "email_rate_limit" | "email_send_failed";

export type SignUpOutcome = {
  /** Raw message for errors without a code; null when `errorCode` is set or on success. */
  error: string | null;
  errorCode: SignUpErrorCode | null;
  needsEmailConfirmation: boolean;
};

type AuthErrorLike = { message: string; code?: string; status?: number };

/** Rate-limit and delivery failures shared by sign-up, resend and password reset. */
export function classifyEmailSendError(
  error: AuthErrorLike,
): "email_rate_limit" | "email_send_failed" | null {
  if (
    error.status === 429 ||
    error.code === "over_email_send_rate_limit" ||
    /rate limit/i.test(error.message)
  ) {
    return "email_rate_limit";
  }
  if (
    error.code === "email_address_not_authorized" ||
    /email address not authorized/i.test(error.message) ||
    /error sending .*email/i.test(error.message)
  ) {
    return "email_send_failed";
  }
  return null;
}

export function classifySignUp(
  data: { user: User | null; session: Session | null },
  error: AuthErrorLike | null,
): SignUpOutcome {
  if (error) {
    // With confirmations off, Supabase reports a duplicate as an explicit error.
    if (error.code === "user_already_exists" || /user already registered/i.test(error.message)) {
      return { error: null, errorCode: "account_exists", needsEmailConfirmation: false };
    }
    const code = classifyEmailSendError(error);
    return code
      ? { error: null, errorCode: code, needsEmailConfirmation: false }
      : { error: error.message, errorCode: null, needsEmailConfirmation: false };
  }

  const identities = data.user?.identities;
  if (data.user && Array.isArray(identities) && identities.length === 0) {
    return { error: null, errorCode: "account_exists", needsEmailConfirmation: false };
  }

  return {
    error: null,
    errorCode: null,
    needsEmailConfirmation: Boolean(data.user && !data.session),
  };
}
