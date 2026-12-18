import { useEffect, useRef, useState } from "react";
import { ImageUp, ScanLine } from "lucide-react";
import { Button } from "@/components/ui/button";
import { decodeQr, decodeQrFromFile } from "@/lib/imageCapture";

type CameraState = "starting" | "live" | "blocked" | "unsupported";

/**
 * Live camera QR scanner with a photo-upload fallback. Calls `onResult` once
 * with the decoded text, then stops the camera.
 */
export function QrScanner({ onResult, active }: { onResult: (text: string) => void; active: boolean }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const doneRef = useRef(false);
  const [camera, setCamera] = useState<CameraState>("starting");
  const [uploadError, setUploadError] = useState("");
  const [reading, setReading] = useState(false);

  useEffect(() => {
    if (!active) return;
    doneRef.current = false;
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let cancelled = false;

    const finish = (text: string) => {
      if (doneRef.current) return;
      doneRef.current = true;
      onResult(text);
    };

    const tick = async () => {
      const video = videoRef.current;
      if (cancelled || doneRef.current || !video) return;
      if (video.readyState >= 2) {
        const text = await decodeQr(video).catch(() => null);
        if (text) return finish(text);
      }
      timer = setTimeout(tick, 250);
    };

    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCamera("unsupported");
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
        if (cancelled) return;
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play().catch(() => undefined);
        setCamera("live");
        tick();
      } catch {
        if (!cancelled) setCamera("blocked");
      }
    })();

    return () => {
      cancelled = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [active, onResult]);

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setUploadError("");
    setReading(true);
    try {
      const text = await decodeQrFromFile(file);
      if (text) {
        doneRef.current = true;
        onResult(text);
      } else {
        setUploadError("No QR code found in that photo. Try a closer, sharper shot.");
      }
    } catch {
      setUploadError("That photo could not be opened.");
    } finally {
      setReading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  return (
    <div className="space-y-3" data-testid="qr-scanner">
      <div className="relative aspect-[4/3] overflow-hidden rounded-xl bg-muted">
        <video
          ref={videoRef}
          className="h-full w-full object-cover"
          playsInline
          muted
          aria-label="Camera preview for scanning a QR code"
        />
        {camera === "live" && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center" aria-hidden>
            <div className="h-1/2 w-1/2 max-w-56 rounded-xl border-2 border-sky/80 shadow-[0_0_0_9999px_rgba(0,0,0,0.35)]" />
          </div>
        )}
        {camera !== "live" && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-6 text-center">
            <ScanLine className="h-6 w-6 text-muted-foreground" aria-hidden />
            <p className="dense text-sm text-muted-foreground" role="status">
              {camera === "starting" && "Starting the camera…"}
              {camera === "blocked" && "Camera access is off. Allow it in your browser, or upload a photo of the QR code."}
              {camera === "unsupported" && "This browser can't open the camera. Upload a photo of the QR code instead."}
            </p>
          </div>
        )}
      </div>
      <p className="dense text-xs text-muted-foreground">
        Point at a DigiCon card, a vCard QR, or any contact QR. It reads automatically.
      </p>
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        className="sr-only"
        onChange={(e) => onFile(e.target.files?.[0])}
        data-testid="qr-upload-input"
        aria-label="Upload a photo of a QR code"
      />
      <Button type="button" variant="outline" size="sm" className="w-full" onClick={() => fileRef.current?.click()} disabled={reading}>
        <ImageUp className="mr-2 h-4 w-4" aria-hidden />
        {reading ? "Reading…" : "Upload a photo of the QR code"}
      </Button>
      {uploadError && (
        <p className="dense text-sm text-destructive" role="alert">
          {uploadError}
        </p>
      )}
    </div>
  );
}
