import type { NextRequest } from "next/server";
import { PUBLIC_CACHE_HEADERS } from "@/lib/api-response";
import { type BlueskyProfile, getBlueskyProfile, searchBlueskyActors } from "@/lib/bluesky";
import { nameOf } from "@/lib/format";
import {
  exploreAccounts,
  exploreActivities,
  exploreProjects,
  getActor,
} from "@/lib/hypercerts/queries";
import { getHandle } from "@/lib/identity";
import { logError } from "@/lib/log";
import { activityHref, actorHref, projectHref } from "@/lib/routes";
import {
  ACCOUNT_CANDIDATES,
  goRow,
  mergeAccounts,
  rank,
  relevance,
  SEARCH_CANDIDATES,
  SEARCH_GROUP_ROWS,
  type SearchActorHit,
  type SearchResults,
  type SearchRow,
} from "@/lib/search";
import { softFail } from "@/lib/soft-fail";
import { isDid, isHandle } from "@/lib/validate";

// The sidebar search's dropdown: the best few activities, projects and
// accounts for what is typed so far (lib/search.ts ranks them), plus a row
// straight to a pasted handle, DID or link. Accounts not on Certified come
// from Bluesky's public search, after the Certified ones. Public data, so the
// CDN may keep a query's answer for a minute.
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

/** True when `getActor` found an actual Certified profile/org record rather than an empty projection. */
function hasCertifiedProfile(actor: NonNullable<Awaited<ReturnType<typeof getActor>>>): boolean {
  return Boolean(
    actor.isOrganization ||
      actor.profile?.displayName ||
      actor.profile?.description ||
      (actor.displayName && actor.displayName !== actor.did) ||
      actor.avatarUrl ||
      actor.joined,
  );
}

/** Resolves a pasted DID (or handle) to a rich Certified or Bluesky account hit. */
async function lookupDirectAccount(identifier: string): Promise<SearchActorHit | null> {
  const actor = await getActor(identifier).catch((err) => {
    logError("[search] direct actor lookup failed", err);
    return null;
  });
  if (actor && hasCertifiedProfile(actor)) {
    const handle =
      actor.handle ??
      (await getHandle(actor.did).catch((err) => {
        logError("[search] handle lookup failed", err);
        return null;
      }));
    const hydrated = { ...actor, handle };
    return {
      did: hydrated.did,
      handle,
      displayName: nameOf(hydrated),
      avatarUrl: hydrated.avatarUrl,
      isOrganization: hydrated.isOrganization,
      certified: true,
      href: actorHref(hydrated),
    };
  }
  const bsky = await getBlueskyProfile(identifier);
  if (bsky) return blueskyHit(bsky);
  if (actor) {
    const handle =
      actor.handle ??
      (await getHandle(actor.did).catch((err) => {
        logError("[search] handle lookup failed", err);
        return null;
      }));
    if (handle) {
      return {
        did: actor.did,
        handle,
        displayName: `@${handle}`,
        avatarUrl: null,
        isOrganization: false,
        certified: false,
        href: `/${encodeURIComponent(handle)}`,
      };
    }
  }
  return null;
}

async function searchActors(q: string, limit: number): Promise<SearchActorHit[]> {
  const cleaned = q.replace(/^@/, "").trim();
  const isIdentifier = isDid(cleaned) || isHandle(cleaned);
  const [direct, certifiedPage, bsky] = await Promise.all([
    isIdentifier ? lookupDirectAccount(cleaned) : Promise.resolve(null),
    isDid(cleaned)
      ? Promise.resolve({ items: [], cursor: null })
      : exploreAccounts({ query: cleaned, sort: "newest", type: "all", limit }).catch(
          softFail({ items: [], cursor: null }, "[search] certified accounts failed"),
        ),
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

  const empty: SearchResults = { go: null, activities: [], projects: [], accounts: [] };
  if (!query) return Response.json(empty, { headers: cacheHeaders });

  const toDirectRow = (direct: SearchActorHit): SearchRow => {
    const meta = direct.certified
      ? direct.handle && direct.displayName !== `@${direct.handle}`
        ? `@${direct.handle}`
        : null
      : direct.handle
        ? `@${direct.handle} · On Bluesky`
        : "On Bluesky";
    return {
      id: direct.did,
      kind: "account",
      href: direct.href,
      title: direct.displayName,
      meta,
      imageUrl: direct.avatarUrl,
      round: !direct.isOrganization,
    };
  };

  const cleaned = query.replace(/^@/, "").trim();

  // A pasted DID resolves straight to its account without running irrelevant
  // full-text searches over titles and bios.
  if (isDid(cleaned)) {
    const direct = await lookupDirectAccount(cleaned);
    if (direct) {
      return Response.json(
        {
          go: null,
          activities: [],
          projects: [],
          accounts: [toDirectRow(direct)],
        } satisfies SearchResults,
        { headers: cacheHeaders },
      );
    }
    return Response.json({ ...empty, go: goRow(query) }, { headers: cacheHeaders });
  }

  const options = { query, sort: "newest", limit: SEARCH_CANDIDATES } as const;
  const [directHandle, activities, projects, accounts, bluesky] = await Promise.all([
    isHandle(cleaned) ? lookupDirectAccount(cleaned) : Promise.resolve(null),
    exploreActivities({ ...options, resolveHandles: false }).catch(
      softFail({ items: [] }, "[search] activities failed"),
    ),
    exploreProjects({ ...options, resolveHandles: false }).catch(
      softFail({ items: [] }, "[search] projects failed"),
    ),
    exploreAccounts({ ...options, type: "all", limit: ACCOUNT_CANDIDATES }).catch(
      softFail({ items: [], cursor: null }, "[search] accounts failed"),
    ),
    searchBlueskyActors(cleaned, ACCOUNT_CANDIDATES, false).then((list) => list.map(blueskyHit)),
  ]);

  const topActivities = rank(query, activities.items, (a) => ({
    primary: a.title,
    secondary: a.summary ?? "",
  })).slice(0, SEARCH_GROUP_ROWS);
  const topProjects = rank(query, projects.items, (p) => ({
    primary: p.title,
    secondary: p.summary ?? "",
  })).slice(0, SEARCH_GROUP_ROWS);

  // Only resolve handles for the rare kept row whose author has no displayName.
  const unresolvedDids = [
    ...new Set(
      [...topActivities, ...topProjects]
        .map((item) => item.author)
        .filter((author) => !author.handle && author.displayName === author.did)
        .map((author) => author.did),
    ),
  ];
  const resolvedHandles = new Map<string, string | null>(
    await Promise.all(
      unresolvedDids.map(
        async (did) =>
          [
            did,
            await getHandle(did).catch((err) => {
              logError("[search] author handle lookup failed", err);
              return null;
            }),
          ] as const,
      ),
    ),
  );
  const authorMeta = (author: { did: string; handle: string | null; displayName: string }) =>
    nameOf({ ...author, handle: author.handle ?? resolvedHandles.get(author.did) ?? null });

  const certifiedRows: SearchRow[] = [
    ...(directHandle ? [toDirectRow(directHandle)] : []),
    ...rank(query, accounts.items, (a) => ({
      primary: `${a.displayName} ${a.handle ?? ""}`,
      secondary: a.description ?? "",
    }))
      .filter((a) => !directHandle || a.did !== directHandle.did)
      .map(
        (a): SearchRow => ({
          id: a.did,
          kind: "account",
          href: a.handle ? `/${encodeURIComponent(a.handle)}` : `/${a.did}`,
          title: nameOf(a),
          meta: a.handle && nameOf(a) !== `@${a.handle}` ? `@${a.handle}` : null,
          imageUrl: a.avatarUrl,
          round: !a.isOrganization,
        }),
      ),
  ];
  const seenAccountDids = new Set<string>([
    ...(directHandle ? [directHandle.did] : []),
    ...accounts.items.map((a) => a.did),
  ]);

  const results: SearchResults = {
    go: directHandle ? null : goRow(query),
    activities: topActivities.map(
      (a): SearchRow => ({
        id: a.uri,
        kind: "activity",
        href: activityHref(a.uri),
        title: a.title,
        meta: authorMeta(a.author),
        imageUrl: a.imageUrl,
        round: false,
      }),
    ),
    projects: topProjects.map(
      (p): SearchRow => ({
        id: p.uri,
        kind: "project",
        href: projectHref(p),
        title: p.title,
        meta: authorMeta(p.author),
        imageUrl: p.imageUrl,
        round: false,
      }),
    ),
    accounts: mergeAccounts(
      certifiedRows,
      // Bluesky's search also matches bios, loosely: only accounts whose
      // name or handle has what was typed, best match first.
      rank(
        cleaned,
        bluesky.filter((a) => a.handle && relevance(cleaned, `${a.displayName} ${a.handle}`) > 0),
        (a) => ({ primary: `${a.displayName} ${a.handle ?? ""}` }),
      ).map((a) => ({
        did: a.did,
        id: a.did,
        kind: "account" as const,
        href: a.href,
        title: a.displayName,
        meta: a.handle ? `@${a.handle} · On Bluesky` : "On Bluesky",
        imageUrl: a.avatarUrl,
        round: true,
      })),
      seenAccountDids,
    ),
  };
  return Response.json(results, { headers: cacheHeaders });
}
