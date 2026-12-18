// Browser image helpers for capture: downsizing a card photo before upload,
// and decoding QR codes from camera frames or photos.

/** Longest edge sent to the card reader. Enough for small print, small enough to upload on mobile data. */
export const CARD_PHOTO_MAX_EDGE = 1600;

/** Scale `width × height` so the longest edge is at most `maxEdge`. */
export function fitWithin(width: number, height: number, maxEdge: number): { width: number; height: number } {
  const longest = Math.max(width, height);
  if (longest <= maxEdge || longest === 0) return { width, height };
  const scale = maxEdge / longest;
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

async function loadBitmap(file: Blob): Promise<ImageBitmap | HTMLImageElement> {
  if (typeof createImageBitmap === "function") {
    try {
      // imageOrientation honours EXIF rotation from phone cameras.
      return await createImageBitmap(file, { imageOrientation: "from-image" });
    } catch {
      /* fall back to <img> (older Safari) */
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    await img.decode();
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function drawToCanvas(source: CanvasImageSource, width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas is not available");
  ctx.drawImage(source, 0, 0, width, height);
  return canvas;
}

/** A photo as a downsized JPEG, base64 without the data-URL prefix. */
export async function photoToJpegBase64(file: Blob, maxEdge = CARD_PHOTO_MAX_EDGE): Promise<string> {
  const bitmap = await loadBitmap(file);
  const { width, height } = fitWithin(bitmap.width, bitmap.height, maxEdge);
  const canvas = drawToCanvas(bitmap, width, height);
  if ("close" in bitmap) bitmap.close();
  return canvas.toDataURL("image/jpeg", 0.85).split(",", 2)[1] ?? "";
}

type Detector = { detect: (source: CanvasImageSource) => Promise<{ rawValue: string }[]> };

let nativeDetector: Detector | null | undefined;

/** The browser's BarcodeDetector for QR, when it has one (Chrome, Android). */
async function getNativeDetector(): Promise<Detector | null> {
  if (nativeDetector !== undefined) return nativeDetector;
  nativeDetector = null;
  const Ctor = (globalThis as { BarcodeDetector?: new (o: { formats: string[] }) => Detector & object }).BarcodeDetector;
  const formats = (Ctor as unknown as { getSupportedFormats?: () => Promise<string[]> })?.getSupportedFormats;
  try {
    if (Ctor && (!formats || (await formats()).includes("qr_code"))) nativeDetector = new Ctor({ formats: ["qr_code"] });
  } catch {
    nativeDetector = null;
  }
  return nativeDetector;
}

/** Decode a QR code from a video frame, canvas or image. Null when none is found. */
export async function decodeQr(source: HTMLVideoElement | HTMLCanvasElement | ImageBitmap | HTMLImageElement): Promise<string | null> {
  const detector = await getNativeDetector();
  if (detector) {
    try {
      const found = await detector.detect(source);
      if (found[0]?.rawValue) return found[0].rawValue;
      return null;
    } catch {
      /* fall through to jsQR */
    }
  }
  const width = source instanceof HTMLVideoElement ? source.videoWidth : source.width;
  const height = source instanceof HTMLVideoElement ? source.videoHeight : source.height;
  if (!width || !height) return null;
  const size = fitWithin(width, height, 800);
  const canvas = drawToCanvas(source, size.width, size.height);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  const pixels = ctx.getImageData(0, 0, size.width, size.height);
  const { default: jsQR } = await import("jsqr");
  return jsQR(pixels.data, size.width, size.height, { inversionAttempts: "attemptBoth" })?.data ?? null;
}

/** Decode a QR code from a photo file (the upload fallback). */
export async function decodeQrFromFile(file: Blob): Promise<string | null> {
  const bitmap = await loadBitmap(file);
  try {
    return await decodeQr(bitmap);
  } finally {
    if ("close" in bitmap) bitmap.close();
  }
}
