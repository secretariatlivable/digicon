// QR codes for a card, generated in the browser. Separate from cardAssets.ts so
// only the pages that draw a QR code (Share, Wallet export) load the encoder.
import qrcode from "qrcode-generator";
import { publicCardUrl } from "@/lib/cardAssets";

/** A scannable QR code for the card's public URL, as a GIF data URL. */
export function qrCodeDataUrl(slug: string, cellSize = 8): string {
  const qr = qrcode(0, "M");
  qr.addData(publicCardUrl(slug));
  qr.make();
  return qr.createDataURL(cellSize, cellSize * 4);
}
