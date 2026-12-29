// Pure geometry and canvas-export helpers for cropping and resizing uploaded
// images (banners, avatars, badge icons, logos, and photos) to recommended
// display dimensions before uploading to the PDS.

export type ImageCropPresetId =
  "banner" | "avatar" | "icon" | "badge" | "logo" | "cover" | "photo" | "document";

type AspectOption = {
  id: string;
  label: string;
  /** Width / height, or null for the image's natural aspect ratio. */
  aspect: number | null;
};

type ImageCropPreset = {
  id: ImageCropPresetId;
  title: string;
  /** Fixed aspect ratio (width / height), or null to start at the image's natural ratio. */
  aspect: number | null;
  /** Target output width for fixed-aspect crops (downscales larger images, never bloats tiny ones). */
  outputWidth?: number;
  /** Target output height for fixed-aspect crops. */
  outputHeight?: number;
  /** Maximum longest edge for flexible-aspect crops. */
  maxDimension: number;
  /** Human-readable size guidance shown in upload hints and the cropper. */
  recommendation: string;
  /** Draw a circular safe-area ring inside the square crop frame (avatars & badge icons). */
  circleGuide: boolean;
  /** Let the user pick between Original, 16:9, 4:3, 1:1, 3:1 aspect ratios. */
  allowAspectChoice: boolean;
  /** Hard byte ceiling enforced on export (matches server upload limits). */
  maxBytes: number;
};

export const IMAGE_CROP_PRESETS: Record<ImageCropPresetId, ImageCropPreset> = {
  banner: {
    id: "banner",
    title: "Crop banner image",
    aspect: 3,
    outputWidth: 1500,
    outputHeight: 500,
    maxDimension: 1500,
    recommendation: "1500 × 500 px (3:1)",
    circleGuide: false,
    allowAspectChoice: false,
    maxBytes: 10_000_000,
  },
  avatar: {
    id: "avatar",
    title: "Crop avatar",
    aspect: 1,
    outputWidth: 800,
    outputHeight: 800,
    maxDimension: 800,
    recommendation: "800 × 800 px (1:1)",
    circleGuide: true,
    allowAspectChoice: false,
    maxBytes: 5_000_000,
  },
  icon: {
    id: "icon",
    title: "Crop icon",
    aspect: 1,
    outputWidth: 800,
    outputHeight: 800,
    maxDimension: 800,
    recommendation: "800 × 800 px (1:1)",
    circleGuide: false,
    allowAspectChoice: false,
    maxBytes: 5_000_000,
  },
  badge: {
    id: "badge",
    title: "Crop badge icon",
    aspect: 1,
    outputWidth: 512,
    outputHeight: 512,
    maxDimension: 512,
    recommendation: "512 × 512 px (1:1)",
    circleGuide: true,
    allowAspectChoice: false,
    maxBytes: 1_000_000,
  },
  logo: {
    id: "logo",
    title: "Adjust logo",
    aspect: null,
    maxDimension: 1200,
    recommendation: "Up to 1200 px wide (PNG or WebP)",
    circleGuide: false,
    allowAspectChoice: true,
    maxBytes: 5_000_000,
  },
  cover: {
    id: "cover",
    title: "Crop cover image",
    aspect: 16 / 9,
    outputWidth: 1600,
    outputHeight: 900,
    maxDimension: 1600,
    recommendation: "1600 × 900 px (16:9)",
    circleGuide: false,
    allowAspectChoice: true,
    maxBytes: 5_000_000,
  },
  photo: {
    id: "photo",
    title: "Crop & resize image",
    aspect: null,
    maxDimension: 1600,
    recommendation: "Up to 1600 px on the longest side",
    circleGuide: false,
    allowAspectChoice: true,
    maxBytes: 10_000_000,
  },
  document: {
    id: "document",
    title: "Crop & resize image",
    aspect: null,
    maxDimension: 1400,
    recommendation: "Up to 1400 px (1 MB max)",
    circleGuide: false,
    allowAspectChoice: true,
    maxBytes: 1_000_000,
  },
};

export const FLEXIBLE_ASPECT_OPTIONS: readonly AspectOption[] = [
  { id: "original", label: "Original", aspect: null },
  { id: "16:9", label: "16:9", aspect: 16 / 9 },
  { id: "4:3", label: "4:3", aspect: 4 / 3 },
  { id: "1:1", label: "1:1", aspect: 1 },
  { id: "3:1", label: "3:1", aspect: 3 },
];

/** Maximum raw file size accepted into the browser cropper before resizing (prevents OOM). */
export const MAX_RAW_CROP_BYTES = 50_000_000;

/** Minimum scale so an image completely covers a crop box with no empty letterbox edges. */
export function getCoverScale(
  imageWidth: number,
  imageHeight: number,
  boxW: number,
  boxH: number,
): number {
  if (imageWidth <= 0 || imageHeight <= 0 || boxW <= 0 || boxH <= 0) return 1;
  return Math.max(boxW / imageWidth, boxH / imageHeight);
}

/** Clamps pan offsets (in box CSS pixels from center) so the image always covers the crop box. */
export function clampPan(
  offsetX: number,
  offsetY: number,
  imageWidth: number,
  imageHeight: number,
  boxW: number,
  boxH: number,
  scale: number,
): { x: number; y: number } {
  const scaledW = imageWidth * scale;
  const scaledH = imageHeight * scale;
  const maxX = Math.max(0, (scaledW - boxW) / 2);
  const maxY = Math.max(0, (scaledH - boxH) / 2);
  return {
    x: Math.max(-maxX, Math.min(maxX, offsetX)),
    y: Math.max(-maxY, Math.min(maxY, offsetY)),
  };
}

type SourceRect = { sx: number; sy: number; sw: number; sh: number };

/** Maps the centered crop box back to exact pixel coordinates in the source image. */
export function getSourceRect(
  imageWidth: number,
  imageHeight: number,
  boxW: number,
  boxH: number,
  scale: number,
  offsetX: number,
  offsetY: number,
): SourceRect {
  const clamped = clampPan(offsetX, offsetY, imageWidth, imageHeight, boxW, boxH, scale);
  const sw = Math.min(imageWidth, boxW / scale);
  const sh = Math.min(imageHeight, boxH / scale);
  const centerX = imageWidth / 2 - clamped.x / scale;
  const centerY = imageHeight / 2 - clamped.y / scale;
  const sx = Math.max(0, Math.min(imageWidth - sw, centerX - sw / 2));
  const sy = Math.max(0, Math.min(imageHeight - sh, centerY - sh / 2));
  return { sx, sy, sw, sh };
}

/** Computes clean integer output pixel dimensions for a crop rectangle and preset. */
export function getOutputSize(
  sw: number,
  sh: number,
  preset: ImageCropPreset,
  activeAspect: number | null,
): { width: number; height: number } {
  const safeW = Math.max(1, sw);
  const safeH = Math.max(1, sh);

  if (
    preset.outputWidth &&
    preset.outputHeight &&
    activeAspect !== null &&
    preset.aspect !== null &&
    Math.abs(activeAspect - preset.aspect) < 0.001
  ) {
    // Cap at recommended dimensions; avoid upscaling smaller sources.
    if (safeW >= preset.outputWidth && safeH >= preset.outputHeight) {
      return { width: preset.outputWidth, height: preset.outputHeight };
    }
    const width = Math.max(1, Math.round(safeW));
    const height = Math.max(1, Math.round(width / activeAspect));
    return { width, height };
  }

  const ratio = activeAspect ?? safeW / safeH;
  const longest = Math.max(safeW, safeH);
  const targetLongest = Math.min(Math.round(longest), preset.maxDimension);
  if (ratio >= 1) {
    const width = Math.max(1, targetLongest);
    const height = Math.max(1, Math.round(width / ratio));
    return { width, height };
  }
  const height = Math.max(1, targetLongest);
  const width = Math.max(1, Math.round(height * ratio));
  return { width, height };
}

function toCanvasBlob(
  canvas: HTMLCanvasElement,
  mime: string,
  quality?: number,
): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob), mime, quality));
}

function replaceExtension(filename: string, ext: string): string {
  const base = filename.replace(/\.[^.]+$/, "") || "image";
  return `${base}.${ext}`;
}

/** Renders the cropped region onto an offscreen canvas and encodes a File within `preset.maxBytes`. */
export async function exportCroppedImage(options: {
  image: HTMLImageElement;
  sourceFile: File;
  sourceRect: SourceRect;
  outputWidth: number;
  outputHeight: number;
  maxBytes: number;
}): Promise<File> {
  const { image, sourceFile, sourceRect, outputWidth, outputHeight, maxBytes } = options;
  const canvas = document.createElement("canvas");
  canvas.width = outputWidth;
  canvas.height = outputHeight;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas rendering is unavailable in this browser.");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(
    image,
    sourceRect.sx,
    sourceRect.sy,
    sourceRect.sw,
    sourceRect.sh,
    0,
    0,
    outputWidth,
    outputHeight,
  );

  // Preserve PNG transparency when the source is PNG or WebP; use JPEG for JPEG inputs.
  const isPng = sourceFile.type === "image/png";
  const isWebp = sourceFile.type === "image/webp";

  const attempts: Array<{ mime: string; ext: string; quality?: number }> = isPng
    ? [
        { mime: "image/png", ext: "png" },
        { mime: "image/webp", ext: "webp", quality: 0.9 },
        { mime: "image/webp", ext: "webp", quality: 0.8 },
      ]
    : isWebp
      ? [
          { mime: "image/webp", ext: "webp", quality: 0.9 },
          { mime: "image/webp", ext: "webp", quality: 0.8 },
          { mime: "image/jpeg", ext: "jpg", quality: 0.82 },
        ]
      : [
          { mime: "image/jpeg", ext: "jpg", quality: 0.9 },
          { mime: "image/jpeg", ext: "jpg", quality: 0.8 },
          { mime: "image/webp", ext: "webp", quality: 0.78 },
        ];

  let lastBlob: { blob: Blob; mime: string; ext: string } | null = null;
  for (const attempt of attempts) {
    const blob = await toCanvasBlob(canvas, attempt.mime, attempt.quality);
    if (!blob) continue;
    lastBlob = { blob, mime: attempt.mime, ext: attempt.ext };
    if (blob.size <= maxBytes) {
      return new File([blob], replaceExtension(sourceFile.name, attempt.ext), {
        type: attempt.mime,
        lastModified: Date.now(),
      });
    }
  }

  if (!lastBlob) throw new Error("Couldn't encode the cropped image.");
  return new File([lastBlob.blob], replaceExtension(sourceFile.name, lastBlob.ext), {
    type: lastBlob.mime,
    lastModified: Date.now(),
  });
}
