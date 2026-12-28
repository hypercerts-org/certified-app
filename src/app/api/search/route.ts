// GET /api/search: the site search's suggestions, and accounts for the account
// pickers.

import type { NextRequest } from "next/server";
import { nameOf } from "@/lib/format";
import { actorHref, projectHref } from "@/lib/navigation/routes";
import { isDid, isHandle } from "@/lib/records/validate";
// upstream: api-search
import {
  type BlueskyProfile,
  getBlueskyProfile,
  searchBlueskyActors,
} from "@/server/external/bluesky";
import { PUBLIC_CACHE_HEADERS } from "@/server/http/api-response";
import { clientIp } from "@/server/http/client-ip";
import { exploreAccounts, getActor, getUnlisted } from "@/server/hypercerts/queries";
import { explorePreview } from "@/server/hypercerts/queries/explore-page";
import {
  goRow,
  SEARCH_GROUP_ROWS,
  type SearchActorHit,
  type SearchResults,
} from "@/server/hypercerts/search";
import { logError } from "@/server/telemetry/log";
import { softFail } from "@/server/telemetry/soft-fail";
import { countInWindow, StoreUnavailableError } from "@/server/valkey";

// The sidebar previews Explore, with a shortcut for a pasted identifier or link.
//
// With `scope=actors` it answers the account pickers instead (ActorPicker:
// Add member, Endorse someone, Award badge, contributors):
// `{ actors }`, an account a handle or DID names first, then Certified
// accounts, then Bluesky's.

const MAX_QUERY = 200;
const DIRECT_LOOKUP_LIMIT_PER_MINUTE = 30;
const cacheHeaders = PUBLIC_CACHE_HEADERS;

async function allowDirectLookup(request: NextRequest): Promise<boolean> {
  try {
    const ip = clientIp(request.headers);
    return (await countInWindow(`rl:search-direct:${ip}`, 60)) <= DIRECT_LOOKUP_LIMIT_PER_MINUTE;
  } catch (err) {
    if (!(err instanceof StoreUnavailableError)) {
      logError("[search] direct lookup rate limit check failed", err);
    }
    return true;
  }
}

/** A Bluesky account as a search hit, after the Certified ones. */
function blueskyHit({ did, handle, displayName, avatarUrl }: BlueskyProfile): SearchActorHit {
  return {
    did,
    handle,
    displayName: displayName ?? (handle ? `@${handle}` : did),
    avatarUrl,
    isOrganization: false,
    certified: false,
    href: actorHref({ did, handle }),
  };
}

/**
 * The Certified or Bluesky account a pasted DID (or handle) names, as a search
 * hit: an unlisted organization too, as whoever names it already knows it.
 */
async function getDirectAccount(identifier: string): Promise<SearchActorHit | null> {
  const actor = await getActor(identifier).catch((err) => {
    logError("[search] direct actor lookup failed", err);
    return null;
  });
  if (actor && (actor.hasProfile || actor.isOrganization)) {
    return {
      did: actor.did,
      handle: actor.handle,
      displayName: nameOf(actor),
      avatarUrl: actor.avatarUrl,
      isOrganization: actor.isOrganization,
      certified: true,
      href: actorHref(actor),
    };
  }
  const bsky = await getBlueskyProfile(identifier);
  if (bsky) return blueskyHit(bsky);
  if (!actor?.handle) return null;
  return {
    did: actor.did,
    handle: actor.handle,
    displayName: `@${actor.handle}`,
    avatarUrl: null,
    isOrganization: false,
    certified: false,
    href: actorHref(actor),
  };
}

async function searchActors(q: string, limit: number): Promise<SearchActorHit[]> {
  const cleaned = q.replace(/^@/, "").trim();
  const isIdentifier = isDid(cleaned) || isHandle(cleaned);
  const [direct, certifiedPage, bsky] = await Promise.all([
    isIdentifier ? getDirectAccount(cleaned) : Promise.resolve(null),
    isIdentifier
      ? Promise.resolve({ items: [], cursor: null })
      : exploreAccounts({
          query: cleaned,
          sort: "newest",
          type: "all",
          limit,
          withTestAccounts: true,
        }).catch(softFail({ items: [], cursor: null }, "[search] certified accounts failed")),
    isDid(cleaned) ? Promise.resolve([]) : searchBlueskyActors(cleaned, limit, true),
  ]);

  // The first hit for an account wins: direct, then Certified, then Bluesky.
  const merged = new Map<string, SearchActorHit>();
  const add = (hit: SearchActorHit) => {
    if (!merged.has(hit.did)) merged.set(hit.did, hit);
  };

  if (direct) add(direct);

  for (const account of certifiedPage.items) {
    add({
      did: account.did,
      handle: account.handle,
      displayName: nameOf(account),
      avatarUrl: account.avatarUrl,
      isOrganization: account.isOrganization,
      certified: true,
      href: actorHref(account),
    });
  }

  // Bluesky doesn't know which organizations asked Certified not to be listed.
  const others = bsky.filter((profile) => !merged.has(profile.did));
  const unlisted = await getUnlisted(others.map((profile) => profile.did)).catch(
    softFail<string[]>([], "[search] unlisted check failed"),
  );
  for (const profile of others) if (!unlisted.includes(profile.did)) add(blueskyHit(profile));

  return [...merged.values()].slice(0, limit);
}

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const query = (params.get("q") ?? "").trim().slice(0, MAX_QUERY);

  if (params.get("scope") === "actors") {
    const rawLimit = Number.parseInt(params.get("limit") ?? "6", 10);
    const limit = Math.min(Math.max(Number.isFinite(rawLimit) ? rawLimit : 6, 1), 12);
    const cleaned = query.replace(/^@/, "").trim();
    if (query.length >= 2 && (isDid(cleaned) || isHandle(cleaned))) {
      if (!(await allowDirectLookup(request))) {
        return Response.json(
          { error: "Too many account lookups. Wait a moment and try again." },
          { status: 429, headers: { "Cache-Control": "no-store", "Retry-After": "60" } },
        );
      }
    }
    const actors = query.length < 2 ? [] : await searchActors(query, limit);
    return Response.json({ actors }, { headers: cacheHeaders });
  }

  const empty: SearchResults = { go: null, projects: [], accounts: [] };
  if (!query) return Response.json(empty, { headers: cacheHeaders });

  const [projects, accounts] = await Promise.all([
    explorePreview("projects", query, SEARCH_GROUP_ROWS).catch(
      softFail({ items: [] }, "[search] projects failed"),
    ),
    explorePreview("accounts", query, SEARCH_GROUP_ROWS).catch(
      softFail({ items: [] }, "[search] accounts failed"),
    ),
  ]);
  const identifier = query.replace(/^@/, "");
  const direct = accounts.items.some((a) => a.did === identifier || a.handle === identifier);
  const results: SearchResults = {
    go: direct ? null : goRow(query),
    projects: projects.items.map((p) => ({
      id: p.uri,
      kind: "project",
      href: projectHref(p),
      title: p.title,
      meta: nameOf(p.author),
      imageUrl: p.coverUrl,
      round: false,
    })),
    accounts: accounts.items.map((a) => ({
      id: a.did,
      kind: "account",
      href: actorHref(a),
      title: nameOf(a),
      meta: a.handle ? `@${a.handle}` : null,
      imageUrl: a.avatarUrl,
      round: !a.isOrganization,
    })),
  };
  return Response.json(results, { headers: cacheHeaders });
}
