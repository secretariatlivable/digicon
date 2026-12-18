/**
 * Pure helpers for the scan-business-card Edge Function. No Deno or network
 * APIs here, so the same file runs under Deno and under Vitest
 * (src/lib/cardScanShared.test.ts).
 *
 * Decision record: docs/adr/0001-business-card-photo-reading.md
 */

/**
 * Default scans per calendar month (Asia/Manila). Override without a code change
 * with the CARD_SCAN_LIMIT_FREE / CARD_SCAN_LIMIT_PAID function secrets.
 */
export const MONTHLY_SCAN_LIMIT = { free: 10, paid: 300 } as const;
/** Upper bound for a configured limit, so a typo can't open an unbounded bill. */
export const MAX_CONFIGURED_LIMIT = 10_000;

export const DEFAULT_CARD_SCAN_MODEL = "claude-haiku-5-5";
export const ALLOWED_MEDIA_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
/** Upper bound on the decoded image. The client sends a ~1600 px JPEG, usually 150–400 KB. */
export const MAX_IMAGE_BYTES = 2_000_000;
/** Request body cap: base64 adds a third, plus the JSON envelope. */
export const MAX_SCAN_BODY_BYTES = 3_000_000;

export const CARD_FIELD_KEYS = ["name", "position", "company", "email", "phone", "website", "address"] as const;
export type CardField = (typeof CARD_FIELD_KEYS)[number];
export type CardFields = Partial<Record<CardField, string>>;

const FIELD_LIMITS: Record<CardField, number> = {
  name: 80,
  position: 120,
  company: 120,
  email: 120,
  phone: 40,
  website: 200,
  address: 300,
};

export class ScanInputError extends Error {
  readonly status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = "ScanInputError";
    this.status = status;
  }
}

/** Checks the body's image and returns its approximate decoded size in bytes. */
export function validateImage(image: unknown, mediaType: unknown): { data: string; mediaType: string; bytes: number } {
  if (typeof mediaType !== "string" || !(ALLOWED_MEDIA_TYPES as readonly string[]).includes(mediaType)) {
    throw new ScanInputError("Send a JPEG, PNG or WebP photo.");
  }
  if (typeof image !== "string" || image.length < 100) throw new ScanInputError("No photo received.");
  const data = image.replace(/^data:[^,]*,/, "");
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(data)) throw new ScanInputError("The photo could not be read.");
  const bytes = Math.floor((data.length * 3) / 4);
  if (bytes > MAX_IMAGE_BYTES) throw new ScanInputError("That photo is too large. Try again closer to the card.", 413);
  return { data, mediaType, bytes };
}

/** First instant of the current month in Asia/Manila (UTC+8, no DST), as ISO. */
export function manilaMonthStart(now: Date = new Date()): string {
  const manila = new Date(now.getTime() + 8 * 3_600_000);
  const startUtc = Date.UTC(manila.getUTCFullYear(), manila.getUTCMonth(), 1) - 8 * 3_600_000;
  return new Date(startUtc).toISOString();
}

/** A configured limit: a whole number 0–MAX_CONFIGURED_LIMIT, else the default. 0 turns scanning off for that tier. */
export function parseLimit(raw: string | undefined | null, fallback: number): number {
  const text = (raw ?? "").trim();
  if (!/^\d+$/.test(text)) return fallback;
  return Math.min(Number(text), MAX_CONFIGURED_LIMIT);
}

export function monthlyLimit(
  paid: boolean,
  config: { free?: string | null; paid?: string | null } = {},
): number {
  return paid
    ? parseLimit(config.paid, MONTHLY_SCAN_LIMIT.paid)
    : parseLimit(config.free, MONTHLY_SCAN_LIMIT.free);
}

const INSTRUCTIONS = [
  "This is a photo of a business card. Read it and call record_card with what is printed on it.",
  "Rules: copy text exactly as printed (keep Filipino, Spanish or other languages as they are).",
  "name is the person's full name, not the company. position is their job title.",
  "If there are several phone numbers, prefer a mobile number. If there are several emails, prefer a personal work address over info@ or sales@.",
  "Leave a field empty when it is not printed. Never guess or invent details.",
  "If the photo is not a business card, call record_card with every field empty.",
].join("\n");

/** The Anthropic Messages API body: one image, one forced tool call returning the fields. */
export function buildScanRequest(model: string, mediaType: string, base64: string): Record<string, unknown> {
  const properties = Object.fromEntries(
    CARD_FIELD_KEYS.map((k) => [k, { type: "string", description: `The card's ${k}, or "" if not printed.` }]),
  );
  return {
    model,
    max_tokens: 600,
    temperature: 0,
    tools: [
      {
        name: "record_card",
        description: "Record the contact details printed on a business card.",
        input_schema: { type: "object", properties, required: [...CARD_FIELD_KEYS], additionalProperties: false },
      },
    ],
    tool_choice: { type: "tool", name: "record_card" },
    messages: [
      {
        role: "user",
        content: [
          { type: "image", source: { type: "base64", media_type: mediaType, data: base64 } },
          { type: "text", text: INSTRUCTIONS },
        ],
      },
    ],
  };
}

/** Pulls the tool input out of a Messages API response and cleans each field. */
export function extractFields(response: unknown): CardFields {
  const content = (response as { content?: unknown })?.content;
  if (!Array.isArray(content)) return {};
  const block = content.find(
    (b): b is { type: string; name: string; input: Record<string, unknown> } =>
      !!b && typeof b === "object" && (b as { type?: string }).type === "tool_use" && (b as { name?: string }).name === "record_card",
  );
  if (!block?.input || typeof block.input !== "object") return {};
  const out: CardFields = {};
  for (const key of CARD_FIELD_KEYS) {
    const raw = block.input[key];
    if (typeof raw !== "string") continue;
    let value = raw.replace(/\s+/g, " ").trim().slice(0, FIELD_LIMITS[key]);
    if (key === "email") value = value.toLowerCase();
    if (key === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) value = "";
    if (key === "website" && value && !/^https?:\/\//i.test(value)) value = `https://${value.replace(/^\/+/, "")}`;
    if (value) out[key] = value;
  }
  return out;
}
