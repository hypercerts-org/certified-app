// Accounts from Bluesky's public AppView, for those not on Certified yet:
// search and the account pickers (api/search), and names and avatars on
// /graph; and handles in bulk for the sitemap. Read-only and best-effort:
// when Bluesky doesn't answer in time, callers get nothing rather than an
// error (getBlueskyHandles throws instead, so its cache keeps no failure).
import "server-only";

import { isDid, isHandle } from "@/lib/records/validate";
import { signImageProxyUrl } from "@/server/external/image-proxy";
import { chunks } from "@/server/hypercerts/queries/client";
import { logError } from "@/server/telemetry/log";

const APPVIEW = "https://public.api.bsky.app";
const TIMEOUT_MS = 3_000;
/** The most accounts `app.bsky.actor.getProfiles` takes at once. */
const PROFILES_BATCH = 25;

/** A Bluesky account, checked: a valid handle or none, an https avatar or none. */
export type BlueskyProfile = {
  did: string;
  handle: string | null;
  displayName: string | null;
  avatarUrl: string | null;
};

/** The account in one of the AppView's profile views, or null if it names none. */
function profileOf(raw: unknown): BlueskyProfile | null {
  if (!raw || typeof raw !== "object") return null;
  const view = raw as Record<string, unknown>;
  if (typeof view.did !== "string" || !isDid(view.did)) return null;
  // Checked, so the handle is safe to put in a link as it is.
  const handle = typeof view.handle === "string" ? view.handle.trim() : "";
  const displayName = typeof view.displayName === "string" ? view.displayName.trim() : "";
  return {
    did: view.did,
    handle: handle !== "handle.invalid" && isHandle(handle) ? handle : null,
    displayName: displayName || null,
    avatarUrl: signImageProxyUrl(view.avatar),
  };
}

/** The JSON body of XRPC query `method`, or null when it fails or times out. */
async function query(method: string, params: URLSearchParams): Promise<unknown> {
  try {
    const res = await fetch(`${APPVIEW}/xrpc/${method}?${params}`, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (res.ok) return await res.json();
    logError(`[bluesky] ${method} failed`, new Error(`HTTP ${res.status}`));
  } catch (err) {
    logError(`[bluesky] ${method} failed`, err);
  }
  return null;
}

/** The profiles in a response's `key` list. */
function profilesIn(body: unknown, key: "actors" | "profiles"): BlueskyProfile[] {
  const list = body && typeof body === "object" ? (body as Record<string, unknown>)[key] : null;
  if (!Array.isArray(list)) return [];
  return list.map(profileOf).filter((p): p is BlueskyProfile => p !== null);
}

/** Accounts matching `q`: `typeahead` for as-you-type pickers, full search otherwise. */
export async function searchBlueskyActors(
  q: string,
  limit: number,
  typeahead: boolean,
): Promise<BlueskyProfile[]> {
  const method = typeahead ? "app.bsky.actor.searchActorsTypeahead" : "app.bsky.actor.searchActors";
  const body = await query(method, new URLSearchParams({ q, limit: String(limit) }));
  return profilesIn(body, "actors");
}

/** The account a DID or handle names, or null. */
export async function getBlueskyProfile(actor: string): Promise<BlueskyProfile | null> {
  return profileOf(await query("app.bsky.actor.getProfile", new URLSearchParams({ actor })));
}

/**
 * The handles Bluesky's AppView verified for `dids` (at most 25, one
 * request): null for an account without a valid one; an account it doesn't
 * know is left out. For the sitemap's many accounts. Throws when Bluesky
 * doesn't answer, so a failure isn't taken, or cached, as "no handle".
 */
export async function getBlueskyHandles(dids: string[]): Promise<Map<string, string | null>> {
  const params = new URLSearchParams(dids.map((did) => ["actors", did]));
  const res = await fetch(`${APPVIEW}/xrpc/app.bsky.actor.getProfiles?${params}`, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`app.bsky.actor.getProfiles: HTTP ${res.status}`);
  return new Map(profilesIn(await res.json(), "profiles").map((p) => [p.did, p.handle]));
}

/** The accounts of `dids` that Bluesky knows, asked for in batches. */
export async function getBlueskyProfiles(dids: string[]): Promise<BlueskyProfile[]> {
  const bodies = await Promise.all(
    chunks(dids, PROFILES_BATCH).map((batch) =>
      query("app.bsky.actor.getProfiles", new URLSearchParams(batch.map((did) => ["actors", did]))),
    ),
  );
  return bodies.flatMap((body) => profilesIn(body, "profiles"));
}
