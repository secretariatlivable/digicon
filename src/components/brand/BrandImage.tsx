import { cn } from "@/lib/utils";
import { publicAsset } from "@/lib/publicAsset";

/**
 * Illustrated DigiCon banners (16:9 posters with text baked in).
 *
 * The source uploads live in public/media/banners and public/ at ~2.4 MB each.
 * The page serves re-encoded copies from public/media/banners/optimized at
 * 800 / 1200 / 1672 px (~80–250 kB), so the browser picks the smallest file
 * that is sharp for the layout width. Images always render at their natural
 * aspect ratio: these posters carry text and must never be cropped.
 */
export const BANNERS = {
  "steps-to-meaning": "Steps-to-Meaning.webp",
  "how-to-create": "How_to-Create.webp",
  "meaningful-connections": "Creatng_Meaningful_Connections.webp",
  "relationship-health-signals": "7-powerful-relahtionship-health-signals.webp",
  "digital-leadership": "Digicon_Digital_Leadersop.webp",
  "meaningful-connections-team": "meaningful_connections.webp",
} as const;

export type BannerName = keyof typeof BANNERS;

const WIDTHS = [800, 1200, 1672] as const;
const NATURAL = { width: 1672, height: 941 };

function variant(name: BannerName, width: number): string {
  return publicAsset(`/media/banners/optimized/${name}-${width}.webp`);
}

export default function BannerImage({
  name,
  alt,
  sizes = "(min-width: 1024px) 50vw, 100vw",
  priority = false,
  className,
  testId,
}: {
  name: BannerName;
  alt: string;
  /** Layout width hint for srcSet selection. Full-width sections should pass a wider value. */
  sizes?: string;
  priority?: boolean;
  className?: string;
  testId: string;
}) {
  return (
    <img
      src={variant(name, 1200)}
      srcSet={WIDTHS.map((w) => `${variant(name, w)} ${w}w`).join(", ")}
      sizes={sizes}
      width={NATURAL.width}
      height={NATURAL.height}
      alt={alt}
      loading={priority ? "eager" : "lazy"}
      decoding="async"
      fetchPriority={priority ? "high" : "auto"}
      className={cn("block h-auto w-full", className)}
      data-testid={testId}
    />
  );
}
