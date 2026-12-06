// Cached network-wide trust & recognition graph assembly for /graph.
// Loads endorsement, award, and recognition upfront (fast, 100% complete),
// while participation can be loaded on demand via getNetworkGraphKindData().
import "server-only";

import { app, org } from "@hypercerts-org/api";
import { cacheLife, cacheTag } from "next/cache";
import { resolveHandleFresh } from "@/lib/identity";
import { logError } from "@/lib/log";
import type {
  GraphBadgeKind,
  GraphEdge,
  GraphNode,
  NetworkGraphData,
} from "@/lib/network/graph-model";
import { readPages } from "@/lib/read-pages";
import { safeUrl } from "@/lib/safe-url";
import { isDid, isHandle } from "@/lib/validate";
import { TRUSTED_EVALUATORS_URI } from "@/lib/views-service";
import { tags } from "../cache";
import { awardSubject, didOf, formatDate, toActorCard } from "../views";
import { type AtUri, api, chunks, type Did, read, readOrNull } from "./client";

/** Loaded on initial /graph visit: all endorsements, awards, and recognitions. */
const INITIAL_GRAPH_KINDS: readonly GraphBadgeKind[] = ["endorsement", "award", "recognition"];

/**
 * Per-kind page ceilings (100 awards per page):
 * - Endorsements get a 20,000-record cap so 100% of endorsements are always loaded.
 */
const MAX_PAGES_BY_KIND: Record<GraphBadgeKind, number> = {
  endorsement: 200,
  award: 50,
  recognition: 50,
  participation: 30,
};

/** Resolve verified `@handle`s via DID docs for top hubs within a bounded time budget. */
const HANDLE_RESOLVE_CAP = 150;
const HANDLE_BATCH_SIZE = 25;
const HANDLE_CALL_TIMEOUT_MS = 1_500;
const HANDLE_BUDGET_MS = 2_500;
const BSKY_PROFILE_CAP = 50;
const BSKY_PROFILE_TIMEOUT_MS = 2_500;

type BskyFallbackProfile = {
  handle: string | null;
  displayName: string | null;
  avatarUrl: string | null;
};

/**
 * Batch-hydrates display names, handles, and avatars from the public Bluesky AppView
 * for ATProto accounts that don't yet have an `app.certified.actor.profile` record
 * (e.g. trusted evaluators whose profile lives on Bluesky). Best-effort with a short
 * timeout so it never blocks or breaks `/graph`.
 */
async function fetchBskyProfiles(dids: Did[]): Promise<Map<Did, BskyFallbackProfile>> {
  const out = new Map<Did, BskyFallbackProfile>();
  if (dids.length === 0) return out;
  await Promise.all(
    chunks(dids, 25).map(async (batch) => {
      try {
        const params = new URLSearchParams();
        for (const did of batch) params.append("actors", did);
        const res = await fetch(
          `https://public.api.bsky.app/xrpc/app.bsky.actor.getProfiles?${params.toString()}`,
          { signal: AbortSignal.timeout(BSKY_PROFILE_TIMEOUT_MS) },
        );
        if (!res.ok) {
          logError("[network-graph] bsky profile lookup failed", new Error(`HTTP ${res.status}`), {
            batchSize: batch.length,
          });
          return;
        }
        const body: unknown = await res.json();
        const profiles =
          body && typeof body === "object" && "profiles" in body && Array.isArray(body.profiles)
            ? body.profiles
            : [];
        for (const raw of profiles) {
          if (!raw || typeof raw !== "object") continue;
          const p = raw as Record<string, unknown>;
          if (typeof p.did !== "string" || !isDid(p.did)) continue;
          const rawHandle = typeof p.handle === "string" ? p.handle.trim() : "";
          const handle =
            rawHandle && rawHandle !== "handle.invalid" && isHandle(rawHandle) ? rawHandle : null;
          const displayName =
            typeof p.displayName === "string" ? p.displayName.trim() || null : null;
          const avatarUrl = safeUrl(p.avatar, true);
          out.set(p.did, { handle, displayName, avatarUrl });
        }
      } catch (err) {
        logError("[network-graph] bsky profile lookup failed", err, { batchSize: batch.length });
      }
    }),
  );
  return out;
}

async function resolveOneHandle(did: string): Promise<string | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      resolveHandleFresh(did),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), HANDLE_CALL_TIMEOUT_MS);
      }),
    ]);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Resolves handles directly (no nested `"use cache: remote"` per DID) in bounded
 * batches so cold `/graph` loads stay fast and don't attach hundreds of per-DID
 * cache entries/tags to the outer cached graph snapshot.
 */
async function resolveHandlesBounded(
  dids: string[],
  budgetMs = HANDLE_BUDGET_MS,
): Promise<Map<string, string | null>> {
  const out = new Map<string, string | null>();
  const deadline = Date.now() + budgetMs;
  for (const batch of chunks(dids, HANDLE_BATCH_SIZE)) {
    if (out.size > 0 && Date.now() >= deadline) break;
    const pairs = await Promise.all(
      batch.map(async (did) => [did, await resolveOneHandle(did)] as const),
    );
    for (const [did, handle] of pairs) out.set(did, handle);
  }
  return out;
}

async function fetchKindAwards(kind: GraphBadgeKind) {
  return readPages(
    async (cursor) => {
      const out = await api.call(
        app.certified.badge.listBadgeAwards,
        {
          badgeTypes: [kind],
          responses: ["accepted", "unanswered"],
          limit: 100,
          cursor,
        },
        read(),
      );
      return { items: out.badgeAwards, cursor: out.cursor };
    },
    { pages: MAX_PAGES_BY_KIND[kind] },
  );
}

async function assembleKinds(
  kinds: readonly GraphBadgeKind[],
  extraDids: readonly Did[] = [],
  resolveHandlesCap = HANDLE_RESOLVE_CAP,
): Promise<{
  nodes: GraphNode[];
  edges: GraphEdge[];
  truncatedKinds: GraphBadgeKind[];
}> {
  const kindResults = await Promise.all(
    kinds.map(async (kind) => ({
      kind,
      page: await fetchKindAwards(kind),
    })),
  );

  const truncatedKinds: GraphBadgeKind[] = [];
  const issuerSeed = new Map<Did, GraphNode>();
  const allDids = new Set<Did>(extraDids);
  const degreeByDid = new Map<Did, number>();
  const seenEdgeUris = new Set<string>();
  const edges: GraphEdge[] = [];

  for (const { kind, page } of kindResults) {
    if (page.more) truncatedKinds.push(kind);

    for (const award of page.items) {
      if (award.responseStatus === "rejected" || seenEdgeUris.has(award.uri)) continue;
      const issuerDid = award.author.did;
      if (!isDid(issuerDid)) continue;
      const subjectRaw = awardSubject(award.record.subject);
      if (!subjectRaw) continue;
      const subjectDid = subjectRaw.startsWith("did:")
        ? subjectRaw
        : subjectRaw.startsWith("at://")
          ? didOf(subjectRaw)
          : null;
      if (!subjectDid || !isDid(subjectDid) || subjectDid === issuerDid) continue;

      seenEdgeUris.add(award.uri);

      if (!issuerSeed.has(issuerDid)) {
        const card = toActorCard(award.author);
        issuerSeed.set(issuerDid, {
          did: card.did,
          handle: card.handle,
          displayName: card.displayName,
          avatarUrl: card.avatarUrl,
          isOrganization: Boolean(card.isOrganization),
        });
      }

      allDids.add(issuerDid);
      allDids.add(subjectDid);
      degreeByDid.set(issuerDid, (degreeByDid.get(issuerDid) ?? 0) + 1);
      degreeByDid.set(subjectDid, (degreeByDid.get(subjectDid) ?? 0) + 1);

      const defRecord = award.badge?.record;
      const createdAt = typeof award.record.createdAt === "string" ? award.record.createdAt : null;
      const parsedTime = createdAt ? new Date(createdAt).getTime() : 0;

      edges.push({
        uri: award.uri,
        badgeUri: award.badge?.uri ?? null,
        badgeTitle: defRecord?.title?.trim() || null,
        issuerDid,
        subjectDid,
        kind,
        note: typeof award.record.note === "string" ? award.record.note.trim() || null : null,
        date: formatDate(createdAt),
        time: Number.isFinite(parsedTime) ? parsedTime : 0,
      });
    }
  }

  // Fast batch profile/avatar hydration via `getActors` (100 DIDs per call).
  const hydratedByDid = new Map<string, GraphNode>();
  const actorPages = await Promise.all(
    chunks([...allDids], 100).map((batch) =>
      api.call(app.certified.actor.getActors, { actors: batch }, read()).catch((err) => {
        logError("[network-graph] getActors batch failed", err, { batchSize: batch.length });
        return { actors: [] };
      }),
    ),
  );
  for (const { actors } of actorPages) {
    for (const actor of actors) {
      const card = toActorCard(actor);
      hydratedByDid.set(card.did, {
        did: card.did,
        handle: card.handle,
        displayName: card.displayName,
        avatarUrl: card.avatarUrl,
        isOrganization: Boolean(card.isOrganization),
      });
    }
  }

  const prioritySet = new Set<Did>(extraDids);
  const sortPriority = (a: Did, b: Did) => {
    const pa = prioritySet.has(a) ? 1 : 0;
    const pb = prioritySet.has(b) ? 1 : 0;
    if (pa !== pb) return pb - pa;
    return (degreeByDid.get(b) ?? 0) - (degreeByDid.get(a) ?? 0);
  };

  // Enrich accounts without a Certified profile (e.g. Bluesky-native trusted evaluators)
  // via a single fast public Bluesky batch lookup.
  const bskyCandidates = [...allDids]
    .filter((did) => {
      const base = hydratedByDid.get(did) ?? issuerSeed.get(did);
      const name = base?.displayName;
      return !name || name.startsWith("did:");
    })
    .sort(sortPriority)
    .slice(0, BSKY_PROFILE_CAP);

  const bskyByDid = await fetchBskyProfiles(bskyCandidates);

  const handleCandidates =
    resolveHandlesCap > 0
      ? [...allDids]
          .filter(
            (did) =>
              !(
                hydratedByDid.get(did)?.handle ??
                issuerSeed.get(did)?.handle ??
                bskyByDid.get(did)?.handle
              ),
          )
          .sort(sortPriority)
          .slice(0, resolveHandlesCap)
      : [];

  const handleByDid =
    handleCandidates.length > 0
      ? await resolveHandlesBounded(handleCandidates)
      : new Map<string, string | null>();

  const nodes: GraphNode[] = [...allDids].map((did) => {
    const base = hydratedByDid.get(did) ?? issuerSeed.get(did);
    const bsky = bskyByDid.get(did);
    const handle = handleByDid.get(did) ?? base?.handle ?? bsky?.handle ?? null;
    const certName =
      base?.displayName && !base.displayName.startsWith("did:") ? base.displayName : null;
    const displayName = certName ?? bsky?.displayName ?? handle ?? did;
    return {
      did,
      handle,
      displayName,
      avatarUrl: base?.avatarUrl ?? bsky?.avatarUrl ?? null,
      isOrganization: base?.isOrganization ?? false,
    };
  });

  return { nodes, edges, truncatedKinds };
}

/** Initial /graph snapshot: all endorsements, awards, and recognitions + trusted evaluators. */
export async function getNetworkGraphData(): Promise<NetworkGraphData> {
  "use cache: remote";
  cacheLife("hours");
  cacheTag(tags.networkGraph(), tags.list(TRUSTED_EVALUATORS_URI));

  // Read the trusted-evaluators list via `readOrNull` (not `"use cache"` helpers
  // so we never nest 60s `public` cache inside `"use cache: remote"`, and not
  // `getIndexedList` so an API outage throws instead of caching `trustedDids: []`).
  const body = await readOrNull(org.hypercerts.collection.getCollection, {
    params: { uri: TRUSTED_EVALUATORS_URI as AtUri },
  });
  const itemUris = body
    ? (body.collection.record.items ?? []).flatMap((item) => item.itemIdentifier?.uri ?? [])
    : [];
  const trustedDids = [...new Set(itemUris.map((uri) => uri.split("/")[2]))].filter(
    (did): did is Did => Boolean(did) && isDid(did),
  );

  const { nodes, edges, truncatedKinds } = await assembleKinds(
    INITIAL_GRAPH_KINDS,
    trustedDids,
    HANDLE_RESOLVE_CAP,
  );

  return {
    nodes,
    edges,
    trustedDids,
    loadedKinds: [...INITIAL_GRAPH_KINDS],
    truncatedKinds,
  };
}

export type NetworkGraphKindSlice = {
  kind: GraphBadgeKind;
  nodes: GraphNode[];
  edges: GraphEdge[];
  truncated: boolean;
};

/** On-demand cached loader for `participation` badges. */
export async function getNetworkGraphKindData(
  kind: "participation",
): Promise<NetworkGraphKindSlice> {
  "use cache: remote";
  cacheLife("hours");
  cacheTag(tags.networkGraph());

  const { nodes, edges, truncatedKinds } = await assembleKinds([kind], [], 80);
  return {
    kind,
    nodes,
    edges,
    truncated: truncatedKinds.includes(kind),
  };
}
