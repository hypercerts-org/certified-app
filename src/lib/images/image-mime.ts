// Tells what kind of image a file is from its first bytes, never from the type
// the browser claims.

/** Sniffs PNG, JPEG, or WebP magic bytes so uploads never trust client MIME headers alone. */
function detectImageMime(bytes: Uint8Array): "image/png" | "image/jpeg" | "image/webp" | null {
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "image/png";
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "image/webp";
  }
  return null;
}

// upstream: sdk-blob-checks
/**
 * `image` retyped by its sniffed bytes (PNG, JPEG, or WebP), whatever type the
 * browser sent; null when it is none of these.
 */
export async function sniffImage(image: Blob): Promise<Blob | null> {
  const bytes = new Uint8Array(await image.arrayBuffer());
  const type = detectImageMime(bytes);
  return type ? new Blob([bytes], { type }) : null;
}
