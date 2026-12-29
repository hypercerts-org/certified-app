// Small text a record keeps in a blob instead of inline: a location record's
// coordinates, for one ("org.hypercerts.defs#smallBlob"). Read from the
// account's own server (com.atproto.sync.getBlob), through a fetch that
// refuses private addresses, capped in size and time.

import "server-only";

import { cacheLife } from "next/cache";
import type { Did } from "@/lib/records/identifiers";
import { getPdsUrl } from "@/server/external/identity";
import { createSafeFetch } from "@/server/external/safe-fetch";
import { createFallbackHandler } from "@/server/telemetry/soft-fail";

/** More than any location needs: a GeoJSON point is under 100 bytes. */
const MAX_BYTES = 4_096;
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
async function fetchBlobText(did: Did, cid: string): Promise<string> {
  "use cache: remote";
  cacheLife("max");
  const url = new URL("/xrpc/com.atproto.sync.getBlob", await getPdsUrl(did));
  url.search = new URLSearchParams({ did, cid }).toString();
  const response = await fetchBlob(url);
  if (!response.ok) throw new Error(`getBlob answered ${response.status}`);
  return response.text();
}

/** A small blob's text, or null if it can't be read now (not cached: retried). */
export async function getBlobText(did: Did, cid: string): Promise<string | null> {
  return fetchBlobText(did, cid).catch(
    createFallbackHandler(null, "[blobs] read failed", { did, cid }),
  );
}
