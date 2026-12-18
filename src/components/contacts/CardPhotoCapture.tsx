import { useRef, useState } from "react";
import { Camera, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ApiError, apiPost } from "@/lib/api";
import { photoToJpegBase64 } from "@/lib/imageCapture";
import type { ScannedFields } from "@/lib/scanParse";

type ScanResponse = {
  fields: { name?: string; position?: string; company?: string; email?: string; phone?: string; website?: string; address?: string };
  remaining: number;
};

/**
 * Photograph (or upload) a paper business card and read it with the
 * scan-business-card Edge Function. The photo is downsized in the browser and
 * is never stored. See docs/adr/0001-business-card-photo-reading.md.
 */
export function CardPhotoCapture({
  onResult,
}: {
  onResult: (fields: ScannedFields, remaining: number) => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setError("");
    setBusy(true);
    try {
      const image = await photoToJpegBase64(file);
      setPreview(`data:image/jpeg;base64,${image}`);
      const res = await apiPost<ScanResponse>("/scan/card", { image, media_type: "image/jpeg" });
      const { address, ...fields } = res.fields ?? {};
      if (!fields.name && !fields.email && !fields.phone && !fields.company) {
        setError("We couldn't find contact details on that photo. Try again with the card filling the frame.");
        return;
      }
      onResult({ ...fields, notes: address ? `Address: ${address}` : undefined }, res.remaining);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "That photo could not be read. Try again, or type the details in.",
      );
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  return (
    <div className="space-y-3" data-testid="card-capture">
      <div className="relative flex aspect-[4/3] items-center justify-center overflow-hidden rounded-xl bg-muted">
        {preview ? (
          <img src={preview} alt="The business card you photographed" className="h-full w-full object-contain" />
        ) : (
          <div className="flex flex-col items-center gap-2 p-6 text-center">
            <Camera className="h-6 w-6 text-muted-foreground" aria-hidden />
            <p className="dense text-sm text-muted-foreground">Lay the card flat in good light and fill the frame.</p>
          </div>
        )}
        {busy && (
          <div className="absolute inset-0 flex items-center justify-center bg-background/70" role="status">
            <p className="dense text-sm font-medium">Reading the card…</p>
          </div>
        )}
      </div>
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="sr-only"
        onChange={(e) => onFile(e.target.files?.[0])}
        data-testid="card-photo-input"
        aria-label="Take or upload a photo of a business card"
      />
      <Button type="button" className="w-full" onClick={() => fileRef.current?.click()} disabled={busy} data-testid="card-photo-button">
        <Camera className="mr-2 h-4 w-4" aria-hidden />
        {preview ? "Take another photo" : "Take a photo of the card"}
      </Button>
      <p className="dense flex items-start gap-1.5 text-xs text-muted-foreground">
        <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
        The photo is sent to our AI provider to read the text, then discarded. It is never stored.
      </p>
      {error && (
        <p className="dense text-sm text-destructive" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
