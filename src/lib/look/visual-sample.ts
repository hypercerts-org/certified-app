// Validated hero/OG image sample passed from `/api/looks/site-design` to
// multimodal vision AI providers so the model can see the target website's
// actual photography, color blocking, typography mood, and brand energy.

type VisualSampleMediaType = "image/jpeg" | "image/png" | "image/webp";

export type VisualSample = {
  mediaType: VisualSampleMediaType;
  base64: string;
};

const MAX_VISION_EDGE_PX = 768;
const MAX_VISUAL_SAMPLE_BASE64_LEN = 2_000_000;
const MAX_RAW_FALLBACK_BASE64_LEN = 550_000;
const JPEG_QUALITY = 0.8;

export function isVisualSample(value: unknown): value is VisualSample {
  if (typeof value !== "object" || value === null) return false;
  const obj = value as Record<string, unknown>;
  const mt = obj.mediaType;
  return (
    (mt === "image/jpeg" || mt === "image/png" || mt === "image/webp") &&
    typeof obj.base64 === "string" &&
    obj.base64.length > 0 &&
    obj.base64.length <= MAX_VISUAL_SAMPLE_BASE64_LEN
  );
}

/**
 * Downscales a fetched website hero image in the browser to a compact <= 768px
 * JPEG so every vision provider (Anthropic, OpenAI, Gemini, OpenRouter) accepts
 * it reliably, quickly, and cheaply. Falls back cleanly in non-canvas environments.
 */
export async function normalizeVisualSampleForVision(
  sample: VisualSample | undefined,
): Promise<VisualSample | undefined> {
  if (!sample) return undefined;
  if (
    typeof document === "undefined" ||
    typeof createImageBitmap !== "function" ||
    typeof atob !== "function"
  ) {
    return sample.base64.length <= MAX_RAW_FALLBACK_BASE64_LEN ? sample : undefined;
  }

  let bitmap: ImageBitmap | null = null;
  try {
    const bin = atob(sample.base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    bitmap = await createImageBitmap(new Blob([bytes], { type: sample.mediaType }));
    const scale = Math.min(1, MAX_VISION_EDGE_PX / Math.max(bitmap.width, bitmap.height, 1));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return undefined;
    // Composite transparent PNG/WebP hero assets onto white instead of opaque black.
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(bitmap, 0, 0, width, height);
    const dataUrl = canvas.toDataURL("image/jpeg", JPEG_QUALITY);
    const prefix = "data:image/jpeg;base64,";
    if (dataUrl.startsWith(prefix) && dataUrl.length > prefix.length) {
      return { mediaType: "image/jpeg", base64: dataUrl.slice(prefix.length) };
    }
    return undefined;
  } catch {
    // Undecodable or corrupt image bytes: omit vision attachment instead of failing the request.
    return undefined;
  } finally {
    bitmap?.close();
  }
}
