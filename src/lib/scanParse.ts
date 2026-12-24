// Turning a scanned QR payload into connection fields, and spotting people
// who are already in the network. Pure functions: no camera, no network.

/** The fields a scan can fill in the add-connection form. */
export interface ScannedFields {
  name?: string;
  company?: string;
  position?: string;
  email?: string;
  phone?: string;
  website?: string;
  avatar_url?: string;
  notes?: string;
}

export type QrResult =
  | { kind: "digicon"; slug: string }
  | { kind: "fields"; fields: ScannedFields };

const clean = (s: string | undefined) => (s ?? "").replace(/\s+/g, " ").trim();

function compact(fields: ScannedFields): ScannedFields {
  const out: ScannedFields = {};
  for (const [k, v] of Object.entries(fields) as [keyof ScannedFields, string | undefined][]) {
    const value = clean(v);
    if (value) out[k] = value;
  }
  return out;
}

/** The hosts whose `/c/:slug` links are DigiCon cards: this app, the configured canonical URL, the live site. */
export function digiconHosts(): string[] {
  const hosts = new Set<string>(["www.digicon.online", "digicon.online", "digicon.asilvainnovations.com"]);
  if (typeof window !== "undefined" && window.location?.hostname) hosts.add(window.location.hostname);
  const canonical = (import.meta.env?.VITE_PUBLIC_APP_URL ?? "").trim();
  if (canonical) {
    try {
      hosts.add(new URL(canonical).hostname);
    } catch {
      /* ignore a malformed setting */
    }
  }
  return [...hosts];
}

/** Classify a decoded QR payload. Only links on `hosts` count as DigiCon cards. */
export function classifyQr(payload: string, hosts: readonly string[]): QrResult {
  const text = payload.trim();
  if (/^BEGIN:VCARD/i.test(text)) return { kind: "fields", fields: parseVcard(text) };
  if (/^MECARD:/i.test(text)) return { kind: "fields", fields: parseMecard(text) };
  if (/^mailto:/i.test(text)) {
    return { kind: "fields", fields: compact({ email: decodeURIComponent(text.slice(7).split("?")[0]) }) };
  }
  if (/^tel:/i.test(text)) return { kind: "fields", fields: compact({ phone: text.slice(4) }) };

  if (/^https?:\/\//i.test(text)) {
    try {
      const url = new URL(text);
      const match = url.pathname.match(/\/c\/([^/]+)\/?$/);
      if (match && hosts.includes(url.hostname)) {
        const slug = decodeURIComponent(match[1]);
        if (slug) return { kind: "digicon", slug };
      }
    } catch {
      /* not a parseable URL: fall through to notes */
      return { kind: "fields", fields: compact({ notes: text }) };
    }
    return { kind: "fields", fields: compact({ website: text }) };
  }
  return { kind: "fields", fields: compact({ notes: text.slice(0, 4000) }) };
}

function unescapeVcard(value: string): string {
  return value.replace(/\\([nN,;\\])/g, (_, c: string) => (c === "n" || c === "N" ? " " : c));
}

function decodeQuotedPrintable(value: string): string {
  const bytes: number[] = [];
  const soft = value.replace(/=\r?\n/g, "");
  for (let i = 0; i < soft.length; i++) {
    if (soft[i] === "=" && /^[0-9A-F]{2}$/i.test(soft.slice(i + 1, i + 3))) {
      bytes.push(parseInt(soft.slice(i + 1, i + 3), 16));
      i += 2;
    } else {
      bytes.push(...new TextEncoder().encode(soft[i]));
    }
  }
  return new TextDecoder().decode(new Uint8Array(bytes));
}

/** Split on unescaped `;`. */
function splitComponents(value: string): string[] {
  return value.split(/(?<!\\);/);
}

/** vCard 2.1 / 3.0 / 4.0: FN (or N), ORG, TITLE, the first TEL / EMAIL / URL, PHOTO when it is a link. */
export function parseVcard(text: string): ScannedFields {
  const unfolded = text.replace(/\r\n/g, "\n").replace(/\n[ \t]/g, "");
  const first: Record<string, string> = {};
  for (const line of unfolded.split("\n")) {
    const colon = line.indexOf(":");
    if (colon < 1) continue;
    const head = line.slice(0, colon);
    let value = line.slice(colon + 1);
    const [rawName, ...params] = head.split(";");
    const name = rawName.replace(/^item\d+\./i, "").toUpperCase();
    if (params.some((p) => /ENCODING=QUOTED-PRINTABLE/i.test(p))) value = decodeQuotedPrintable(value);
    if (!(name in first)) first[name] = value;
  }

  let name = clean(unescapeVcard(first.FN ?? ""));
  if (!name && first.N) {
    const [family = "", given = ""] = splitComponents(first.N).map(unescapeVcard);
    name = clean(`${given} ${family}`);
  }
  const photo = first.PHOTO ?? "";
  return compact({
    name,
    company: unescapeVcard(splitComponents(first.ORG ?? "")[0] ?? ""),
    position: unescapeVcard(first.TITLE ?? ""),
    phone: unescapeVcard(first.TEL ?? ""),
    email: unescapeVcard(first.EMAIL ?? ""),
    website: unescapeVcard(first.URL ?? ""),
    avatar_url: /^https:\/\//i.test(photo) ? photo : "",
  });
}

/** MECARD (DoCoMo): `MECARD:N:Last,First;TEL:…;EMAIL:…;URL:…;ORG:…;NOTE:…;;` */
export function parseMecard(text: string): ScannedFields {
  const body = text.replace(/^MECARD:/i, "");
  const first: Record<string, string> = {};
  for (const part of splitComponents(body)) {
    const colon = part.indexOf(":");
    if (colon < 1) continue;
    const key = part.slice(0, colon).toUpperCase();
    const value = part.slice(colon + 1).replace(/\\([;:,\\])/g, "$1");
    if (!(key in first)) first[key] = value;
  }
  const [family = "", given = ""] = (first.N ?? "").split(",");
  return compact({
    name: `${given} ${family}`,
    company: first.ORG,
    phone: first.TEL,
    email: first.EMAIL,
    website: first.URL,
    notes: first.NOTE,
  });
}

/** Last ten digits of a phone number ("" when too short to compare). */
export function phoneKey(phone: string): string {
  const digits = (phone ?? "").replace(/\D/g, "");
  return digits.length >= 7 ? digits.slice(-10) : "";
}

type Matchable = { id: string; name: string; email: string; phone: string };

/** The first connection with the same email (any case) or phone, or null. */
export function findDuplicate<T extends Matchable>(
  network: readonly T[],
  candidate: { email: string; phone: string },
): T | null {
  const email = candidate.email.trim().toLowerCase();
  const phone = phoneKey(candidate.phone);
  if (!email && !phone) return null;
  return (
    network.find(
      (r) => (email && r.email.trim().toLowerCase() === email) || (phone && phoneKey(r.phone) === phone),
    ) ?? null
  );
}

/** Existing values, overwritten only by scanned values that are non-empty. */
export function mergeScanned<T extends object>(existing: T, scanned: Partial<T>): T {
  const out = { ...existing };
  for (const [k, v] of Object.entries(scanned)) {
    if (typeof v === "string" ? v.trim() : v !== undefined && v !== null) {
      (out as Record<string, unknown>)[k] = v;
    }
  }
  return out;
}
