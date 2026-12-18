import "server-only";

import { cacheLife } from "next/cache";
import { getPdsUrl } from "@/lib/identity";
import { createSafeFetch } from "@/lib/safe-fetch";
import { softFail } from "@/lib/soft-fail";

// Small text a record keeps in a blob instead of inline: a location record's
// coordinates, for one ("org.hypercerts.defs#smallBlob"). Read from the
// account's own server (com.atproto.sync.getBlob), through a fetch that
// refuses private addresses, capped in size and time.

/** More than any coordinate or GeoJSON polygon location needs (128 KB). */
const MAX_BYTES = 131_072;
const TIMEOUT_MS = 4_000;

// atproto's safe fetch (as in identity.ts), with this module's caps: it
// rejects a larger Content-Length, and errors a streamed body (chunked, with
// no Content-Length) as soon as it passes the cap, so nothing larger is
// buffered. The timeout covers reading the body too.
const fetchBlob = createSafeFetch({
  allowImplicitRedirect: true,
  responseMaxSize: MAX_BYTES,
  timeout: TIMEOUT_MS,
});

/** A blob's text, cached for good: a blob never changes under its CID. */
async function fetchBlobText(did: string, cid: string): Promise<string> {
  "use cache: remote";
  cacheLife("max");
  const url = new URL("/xrpc/com.atproto.sync.getBlob", await getPdsUrl(did));
  url.search = new URLSearchParams({ did, cid }).toString();
  const response = await fetchBlob(url);
  if (!response.ok) throw new Error(`getBlob answered ${response.status}`);
  return response.text();
}

/** A small blob's text, or null if it can't be read now (not cached: retried). */
export async function getBlobText(did: string, cid: string): Promise<string | null> {
  return fetchBlobText(did, cid).catch(softFail(null, "[blobs] read failed", { did, cid }));
}

/**
 * Uncached direct blob read using a pre-resolved PDS origin. Used by bulk
 * cached snapshots (such as `/map`) so reading hundreds of location blobs
 * doesn't nest hundreds of per-blob `"use cache: remote"` entries.
 */
export async function readBlobTextDirect(
  did: string,
  cid: string,
  pdsOrigin: string,
): Promise<string | null> {
  try {
    const url = new URL("/xrpc/com.atproto.sync.getBlob", pdsOrigin);
    url.search = new URLSearchParams({ did, cid }).toString();
    const response = await fetchBlob(url);
    if (!response.ok) {
      void response.body?.cancel();
      return null;
    }
    return await response.text();
  } catch {
    return null;
  }
}
