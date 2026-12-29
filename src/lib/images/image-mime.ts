// Tells what kind of image bytes hold from their magic header, never from
// headers or file extensions.

const PNG_HEADER_BYTES = 8;
const JPEG_HEADER_BYTES = 3;
const WEBP_HEADER_BYTES = 12;
const GIF_HEADER_BYTES = 6;

/**
 * Sniffs PNG, JPEG, WebP, or GIF magic bytes so proxied images never trust
 * upstream Content-Type headers. Rejects SVG, HTML, and any non-image bytes.
 */
export function detectImageMime(
  bytes: Uint8Array,
): "image/png" | "image/jpeg" | "image/webp" | "image/gif" | null {
  if (
    bytes.length >= PNG_HEADER_BYTES &&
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
  if (
    bytes.length >= JPEG_HEADER_BYTES &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff
  ) {
    return "image/jpeg";
  }
  if (
    bytes.length >= WEBP_HEADER_BYTES &&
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
  if (
    bytes.length >= GIF_HEADER_BYTES &&
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38 &&
    (bytes[4] === 0x37 || bytes[4] === 0x39) &&
    bytes[5] === 0x61
  ) {
    return "image/gif";
  }
  return null;
}
