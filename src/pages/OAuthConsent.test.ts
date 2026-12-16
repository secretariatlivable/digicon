import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase", () => ({ supabase: {} }));
const { consentClientName, consentScopes } = await import("@/pages/OAuthConsent");

describe("OAuth consent copy", () => {
  it("describes standard scopes in plain words, once each", () => {
    expect(consentScopes("openid email profile email")).toEqual([
      "Confirm that you are signed in to DigiCon",
      "See your email address",
      "See your name and profile photo",
    ]);
    expect(consentScopes(["openid", "custom:read"])).toEqual([
      "Confirm that you are signed in to DigiCon",
      "Access: custom:read",
    ]);
    expect(consentScopes(undefined)).toEqual([]);
  });

  it("names the app from whichever field Supabase sends", () => {
    expect(consentClientName({ authorization_id: "a", client: { name: "Notion" } })).toBe("Notion");
    expect(consentClientName({ authorization_id: "a", client_name: "Zapier" })).toBe("Zapier");
    expect(consentClientName({ authorization_id: "a", client_id: "abc123" })).toBe("abc123");
    expect(consentClientName(null)).toBe("An application");
  });
});
