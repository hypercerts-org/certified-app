// Images stored as blobs in an account's repository, and the URLs that show
// them. Shared by the server's view models (hypercerts/views), rich text, and
// the editor in the browser.
//
// Images are blobs on the author's PDS, up to 5 MB (10 MB for large images),
// and the API returns only their references. They are served through the
// Bluesky CDN, which fetches the blob from the account's PDS (for any record,
// not only Bluesky's), resizes it and caches it. That is Bluesky's
// infrastructure, not a service offered to other apps: a dependency to replace
// once the API returns image URLs of its own.

const CID = /^(?:b[a-z2-7]{20,}|Qm[1-9A-HJ-NP-Za-km-z]{44})$/;

/**
 * The CID of a blob reference: its `ref` as a string, a `{ $link }`, a
 * DAG-JSON `{ "/" }`, or a parsed CID (which stringifies to its base32 form).
 * Some records hold junk ("[object Object]"): only a CID's shape passes.
 */
export function blobCid(blob: unknown): string | null {
  if (!blob || typeof blob !== "object") return null;
  const ref = (blob as { ref?: unknown }).ref;
  const link =
    ref && typeof ref === "object"
      ? ((ref as { $link?: unknown }).$link ?? (ref as { "/"?: unknown })["/"])
      : undefined;
  const cid =
    typeof ref === "string" ? ref : typeof link === "string" ? link : ref ? String(ref) : "";
  return CID.test(cid) ? cid : null;
}

// Each use asks for the size it shows: a 128px square for avatars and row
// thumbnails (about 6 KB), 1000px for the full-size avatar viewer, card and
// in-text images, the banner preset for banners, and the original for an
// image opened on its own.
const IMAGE_PRESET = {
  thumbnail: "avatar_thumbnail",
  avatar: "avatar",
  card: "feed_thumbnail",
  banner: "banner",
  full: "feed_fullsize",
} as const;

export type ImageSize = keyof typeof IMAGE_PRESET;

// upstream: api-image-urls
const CDN = "https://cdn.bsky.app/img/";

/** Blob `cid` in `did`'s repository, through the image CDN at `size`. */
export function blobImageUrl(did: string, cid: string, size: ImageSize): string {
  return `${CDN}${IMAGE_PRESET[size]}/plain/${did}/${cid}@jpeg`;
}

/**
 * `url` when the image CDN serves it; null for any other. For an image a
 * record gives as a URL: a browser showing it loads it from that URL's host,
 * which the record's author chose, and which would then see the address of
 * everyone who opens a page the record is on.
 */
export function cdnImageUrl(url: string | null): string | null {
  return url?.startsWith(CDN) ? url : null;
}

/**
 * The image behind a `blobImageUrl` at another size; any other URL as it is.
 * The banner and thumbnail sizes crop (to 3:1, or a square): a share image
 * asks for the "card" size to show a picture whole.
 */
export function resizedImageUrl(url: string | null, size: ImageSize): string | null {
  if (!url?.startsWith(CDN)) return url;
  return CDN + url.slice(CDN.length).replace(/^[a-z_]+\//, `${IMAGE_PRESET[size]}/`);
}
