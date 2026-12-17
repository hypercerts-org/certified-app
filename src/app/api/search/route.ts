import type { NextRequest } from "next/server";
import { PUBLIC_CACHE_HEADERS } from "@/lib/api-response";
import { type BlueskyProfile, getBlueskyProfile, searchBlueskyActors } from "@/lib/bluesky";
import { explorePreview } from "@/lib/explore";
import { nameOf } from "@/lib/format";
import { exploreAccounts, getActor } from "@/lib/hypercerts/queries";
import { logError } from "@/lib/log";
import { actorHref, projectHref } from "@/lib/routes";
import { goRow, SEARCH_GROUP_ROWS, type SearchActorHit, type SearchResults } from "@/lib/search";
import { softFail } from "@/lib/soft-fail";
import { isDid, isHandle } from "@/lib/validate";

// The sidebar previews Explore, with a shortcut for a pasted identifier or link.
//
// With `scope=actors` it answers the account pickers instead (ActorPicker:
// Add member, Endorse someone, Award badge, contributors):
// `{ actors }`, an account a handle or DID names first, then Certified
// accounts, then Bluesky's.

const MAX_QUERY = 200;
const cacheHeaders = PUBLIC_CACHE_HEADERS;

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

/** Resolves a pasted DID (or handle) to a rich Certified or Bluesky account hit. */
async function lookupDirectAccount(identifier: string): Promise<SearchActorHit | null> {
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
    isIdentifier ? lookupDirectAccount(cleaned) : Promise.resolve(null),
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

  for (const profile of bsky) add(blueskyHit(profile));

  return [...merged.values()].slice(0, limit);
}

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const query = (params.get("q") ?? "").trim().slice(0, MAX_QUERY);

  if (params.get("scope") === "actors") {
    const rawLimit = Number.parseInt(params.get("limit") ?? "6", 10);
    const limit = Math.min(Math.max(Number.isFinite(rawLimit) ? rawLimit : 6, 1), 12);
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
      imageUrl: p.imageUrl,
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
