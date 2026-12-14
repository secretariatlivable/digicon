// @vitest-environment node
import { describe, expect, it } from "vitest";
import { classifySignUp, classifyEmailSendError } from "@/lib/signupResult";

const user = (identities: unknown) => ({ id: "u1", identities }) as never;

describe("classifySignUp", () => {
  it("new account awaiting confirmation: email was sent", () => {
    expect(classifySignUp({ user: user([{ id: "i1" }]), session: null }, null)).toEqual({
      error: null,
      errorCode: null,
      needsEmailConfirmation: true,
    });
  });

  it("confirmations off: session returned, nothing to confirm", () => {
    expect(
      classifySignUp({ user: user([{ id: "i1" }]), session: {} as never }, null),
    ).toEqual({ error: null, errorCode: null, needsEmailConfirmation: false });
  });

  it("already-registered address: Supabase returns an identity-less user and sends no email", () => {
    const result = classifySignUp({ user: user([]), session: null }, null);
    expect(result.errorCode).toBe("account_exists");
    expect(result.needsEmailConfirmation).toBe(false);
  });

  it("missing identities field is not treated as an existing account", () => {
    expect(classifySignUp({ user: user(undefined), session: null }, null).errorCode).toBeNull();
  });

  it("confirmations off: 'User already registered' error maps to the same code", () => {
    expect(
      classifySignUp(
        { user: null, session: null },
        { message: "User already registered", code: "user_already_exists", status: 422 },
      ).errorCode,
    ).toBe("account_exists");
  });

  it("email rate limit is reported, not swallowed", () => {
    const result = classifySignUp(
      { user: null, session: null },
      { message: "email rate limit exceeded", code: "over_email_send_rate_limit", status: 429 },
    );
    expect(result.errorCode).toBe("email_rate_limit");
  });

  it("SMTP failure is reported as an email delivery problem", () => {
    const result = classifySignUp(
      { user: null, session: null },
      { message: "Error sending confirmation email", status: 500 },
    );
    expect(result.errorCode).toBe("email_send_failed");
  });

  it("other errors keep Supabase's message", () => {
    expect(
      classifySignUp({ user: null, session: null }, { message: "Password is too weak" }),
    ).toEqual({ error: "Password is too weak", errorCode: null, needsEmailConfirmation: false });
  });
});

describe("classifyEmailSendError", () => {
  it("recognises the rate limit by code or status", () => {
    expect(classifyEmailSendError({ message: "x", status: 429 })).toBe("email_rate_limit");
  });
  it("recognises reset/recovery send failures", () => {
    expect(classifyEmailSendError({ message: "Error sending recovery email" })).toBe(
      "email_send_failed",
    );
  });
  it("built-in mailer refusing a non-team address is a delivery failure", () => {
    expect(
      classifyEmailSendError({ message: "Email address not authorized", code: "email_address_not_authorized" }),
    ).toBe("email_send_failed");
  });
  it("returns null for unrelated errors", () => {
    expect(classifyEmailSendError({ message: "Invalid login credentials" })).toBeNull();
  });
});
