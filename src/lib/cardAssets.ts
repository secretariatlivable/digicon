// QR codes and vCards for a card, generated in the browser. These replaced the
// FastAPI /public/cards/:slug/qr.png and /vcard endpoints: both are pure
// functions of public card data, so they need no server and work offline.
import qrcode from "qrcode-generator";
import { appUrl } from "@/lib/api";
import type { DigitalCard } from "@/types";

/**
 * The URL a printed QR code opens. VITE_PUBLIC_APP_URL pins it to the
 * canonical site, so a QR generated on a preview deploy still points home.
 */
export function publicCardUrl(slug: string): string {
  const canonical = (import.meta.env.VITE_PUBLIC_APP_URL ?? "").trim().replace(/\/+$/, "");
  const path = `/c/${encodeURIComponent(slug)}`;
  return canonical ? `${canonical}${path}` : appUrl(path);
}

/** A scannable QR code for the card's public URL, as a GIF data URL. */
export function qrCodeDataUrl(slug: string, cellSize = 8): string {
  const qr = qrcode(0, "M");
  qr.addData(publicCardUrl(slug));
  qr.make();
  return qr.createDataURL(cellSize, cellSize * 4);
}

/** vCard 3.0 text escaping: backslash, comma, semicolon and newlines. */
function escapeVCard(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/,/g, "\\,").replace(/;/g, "\\;");
}

export function vcardText(card: Pick<DigitalCard, "name" | "title" | "company" | "phone" | "email" | "website">): string {
  return [
    "BEGIN:VCARD",
    "VERSION:3.0",
    `FN:${escapeVCard(card.name)}`,
    `TITLE:${escapeVCard(card.title)}`,
    `ORG:${escapeVCard(card.company)}`,
    `TEL;TYPE=CELL:${escapeVCard(card.phone)}`,
    `EMAIL:${escapeVCard(card.email)}`,
    `URL:${escapeVCard(card.website)}`,
    "END:VCARD",
  ].join("\r\n");
}

/** href for an <a download> that saves the card to the phone's contacts. */
export function vcardHref(card: Parameters<typeof vcardText>[0]): string {
  return `data:text/vcard;charset=utf-8,${encodeURIComponent(vcardText(card))}`;
}

export function vcardFileName(card: Pick<DigitalCard, "slug">): string {
  return `${card.slug || "digicon-card"}.vcf`;
}
