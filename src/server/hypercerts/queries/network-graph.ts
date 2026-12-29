// Cached network-wide trust & recognition graph assembly for /graph.
// Loads endorsement, award, and recognition upfront (fast, 100% complete),
// while participation can be loaded on demand via getNetworkGraphKindData().
import "server-only";

import { app, org } from "@hypercerts-org/api";
import { cacheLife, cacheTag } from "next/cache";
import { lexiconLimits } from "@/lib/generated/lexicon-limits";
import type {
  GraphBadgeKind,
  GraphEdge,
  GraphNode,
  NetworkGraphData,
} from "@/lib/network/graph-model";
import { itemUrisOf } from "@/lib/records/lists";
import { isDid } from "@/lib/records/validate";
import { getBlueskyProfiles } from "@/server/external/bluesky";
import { resolveHandleFresh } from "@/server/external/identity";
import {
  readTrustedEvaluatorDidsFromPds,
  TRUSTED_EVALUATORS_URI,
} from "@/server/external/views-service";
import { readPages } from "@/server/hypercerts/read-pages";
import { logError } from "@/server/telemetry/log";
import { softFail } from "@/server/telemetry/soft-fail";
import { tags } from "../cache";
import { awardSubject, didOf, formatDate, isAllowedBadgeIssuer, toActorCard } from "../views";
import { type AtUri, api, chunks, type Did, fetchOrNull, requestOptions } from "./client";

/** As sent in a URL: anyone can award longer ones, and enough make `getActors` refuse. */
const MAX_DID_LENGTH = lexiconLimits["app.certified.defs#did"].did.maxLength;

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
/**
 * Raw page scan ceiling per kind when skipping flooded issuers during paging
 * (F32): allows scanning past burst pages from a single spammer while keeping
 * retained awards capped at `MAX_PAGES_BY_KIND[kind] * 100`.
 */
const MAX_SCAN_PAGES_BY_KIND: Record<GraphBadgeKind, number> = {
  endorsement: 250,
  award: 150,
  recognition: 150,
  participation: 90,
};
const MAX_PRIORITY_PAGES_PER_BATCH = 20;

/** Resolve verified `@handle`s via DID docs for top hubs within a bounded time budget. */
const HANDLE_RESOLVE_CAP = 150;
const HANDLE_BATCH_SIZE = 25;
const HANDLE_CALL_TIMEOUT_MS = 1_500;
const HANDLE_BUDGET_MS = 2_500;
const BSKY_PROFILE_CAP = 50;
/** Cap awards per issuer per kind so one account cannot flood /graph or displace legitimate edges. */
const MAX_AWARDS_PER_ISSUER = 500;
const MAX_BADGE_TITLE_CHARS = 120;
const MAX_NOTE_CHARS = 500;
const MAX_DISPLAY_NAME_CHARS = 120;

function trimBounded(value: unknown, maxChars: number): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.length > maxChars ? `${trimmed.slice(0, maxChars - 1)}…` : trimmed;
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
  const handles = new Map<string, string | null>();
  const deadline = Date.now() + budgetMs;
  for (const batch of chunks(dids, HANDLE_BATCH_SIZE)) {
    if (handles.size > 0 && Date.now() >= deadline) break;
    const pairs = await Promise.all(
      batch.map(async (did) => [did, await resolveOneHandle(did)] as const),
    );
    for (const [did, handle] of pairs) handles.set(did, handle);
  }
  return handles;
}

async function fetchPriorityAwards(kind: GraphBadgeKind, authors: readonly Did[]) {
  const batches = chunks([...new Set(authors)], 100);
  const pages = await Promise.all(
    batches.map(async (batch) => {
      const retainedByIssuer = new Map<string, number>();
      return readPages(
        async (cursor) => {
          const page = await api.call(
            app.certified.badge.listBadgeAwards,
            {
              badgeTypes: [kind],
              authors: batch,
              responses: ["accepted", "unanswered"],
              limit: 100,
              cursor,
            },
            requestOptions(),
          );
          const kept = [];
          for (const award of page.badgeAwards) {
            if (award.responseStatus === "rejected") continue;
            const issuer = award.author?.did;
            if (typeof issuer !== "string") continue;
            const seen = retainedByIssuer.get(issuer) ?? 0;
            if (seen >= MAX_AWARDS_PER_ISSUER) continue;
            retainedByIssuer.set(issuer, seen + 1);
            kept.push(award);
          }
          return { items: kept, cursor: page.cursor };
        },
        { pages: MAX_PRIORITY_PAGES_PER_BATCH, onLimit: "return-truncated" },
      );
    }),
  );
  return { items: pages.flatMap((page) => page.items), more: pages.some((page) => page.more) };
}

async function fetchKindAwards(kind: GraphBadgeKind, priorityAuthors: readonly Did[] = []) {
  const retainedByIssuer = new Map<string, number>();
  const [priority, scan] = await Promise.all([
    fetchPriorityAwards(kind, priorityAuthors),
    readPages(
      async (cursor) => {
        const page = await api.call(
          app.certified.badge.listBadgeAwards,
          {
            badgeTypes: [kind],
            responses: ["accepted", "unanswered"],
            limit: 100,
            cursor,
          },
          requestOptions(),
        );
        // Apply per-issuer cap while paging (F32) so one flooding issuer cannot
        // exhaust the retained item budget and displace older legitimate awards.
        const kept = [];
        for (const award of page.badgeAwards) {
          if (award.responseStatus === "rejected") continue;
          const issuer = award.author?.did;
          if (typeof issuer !== "string") continue;
          const seen = retainedByIssuer.get(issuer) ?? 0;
          if (seen >= MAX_AWARDS_PER_ISSUER) continue;
          retainedByIssuer.set(issuer, seen + 1);
          kept.push(award);
        }
        return { items: kept, cursor: page.cursor };
      },
      {
        pages: MAX_SCAN_PAGES_BY_KIND[kind],
        items: MAX_PAGES_BY_KIND[kind] * 100,
        onLimit: "return-truncated",
      },
    ),
  ]);
  return {
    items: [...priority.items, ...scan.items],
    more: priority.more || scan.more,
  };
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
      page: await fetchKindAwards(kind, extraDids),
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
    const countByIssuer = new Map<Did, number>();

    for (const award of page.items) {
      try {
        if (award.responseStatus === "rejected" || seenEdgeUris.has(award.uri)) continue;
        const issuerDid = award.author?.did;
        if (typeof issuerDid !== "string" || !isDid(issuerDid)) continue;
        if (!isAllowedBadgeIssuer(award.badge?.record, issuerDid)) continue;
        const issuerCount = countByIssuer.get(issuerDid) ?? 0;
        if (issuerCount >= MAX_AWARDS_PER_ISSUER) continue;
        const subjectRaw = awardSubject(award.record?.subject);
        if (!subjectRaw) continue;
        const subjectDid = subjectRaw.startsWith("did:")
          ? subjectRaw
          : subjectRaw.startsWith("at://")
            ? didOf(subjectRaw)
            : null;
        if (
          !subjectDid ||
          !isDid(subjectDid) ||
          encodeURIComponent(subjectDid).length > MAX_DID_LENGTH ||
          subjectDid === issuerDid
        ) {
          continue;
        }

        seenEdgeUris.add(award.uri);
        countByIssuer.set(issuerDid, issuerCount + 1);

        if (!issuerSeed.has(issuerDid)) {
          const card = toActorCard(award.author);
          issuerSeed.set(issuerDid, {
            did: card.did,
            handle: card.handle,
            displayName: trimBounded(card.displayName, MAX_DISPLAY_NAME_CHARS) ?? card.did,
            avatarUrl: card.avatarUrl,
            isOrganization: Boolean(card.isOrganization),
          });
        }

        allDids.add(issuerDid);
        allDids.add(subjectDid);
        degreeByDid.set(issuerDid, (degreeByDid.get(issuerDid) ?? 0) + 1);
        degreeByDid.set(subjectDid, (degreeByDid.get(subjectDid) ?? 0) + 1);

        const defRecord = award.badge?.record;
        const createdAt =
          typeof award.record?.createdAt === "string" ? award.record.createdAt : null;
        const parsedTime = createdAt ? new Date(createdAt).getTime() : 0;

        edges.push({
          uri: award.uri,
          badgeUri: award.badge?.uri ?? null,
          badgeTitle: trimBounded(defRecord?.title, MAX_BADGE_TITLE_CHARS),
          issuerDid,
          subjectDid,
          kind,
          note: trimBounded(award.record?.note, MAX_NOTE_CHARS),
          dateLabel: formatDate(createdAt),
          time: Number.isFinite(parsedTime) ? parsedTime : 0,
        });
      } catch (err) {
        logError("[network-graph] skipping malformed award", err, { uri: award?.uri });
      }
    }
  }

  // Names and avatars in batches via `getActors` (100 DIDs per call). Let
  // batch failures throw out of `"use cache: remote"` so degraded names or
  // missing unlisted-visibility flags are never cached for hours.
  const nodeByDid = new Map<string, GraphNode>();
  const actorPages = await Promise.all(
    chunks([...allDids], 100).map((batch) =>
      api.call(app.certified.actor.getActors, { actors: batch }, requestOptions()),
    ),
  );
  const unlistedDids = new Set<string>();
  for (const { actors } of actorPages) {
    for (const actor of actors) {
      if (actor.organization?.record.visibility === "unlisted") {
        unlistedDids.add(actor.did);
        continue;
      }
      const card = toActorCard(actor);
      nodeByDid.set(card.did, {
        did: card.did,
        handle: card.handle,
        displayName: trimBounded(card.displayName, MAX_DISPLAY_NAME_CHARS) ?? card.did,
        avatarUrl: card.avatarUrl,
        isOrganization: Boolean(card.isOrganization),
      });
    }
  }
  const visibleEdges =
    unlistedDids.size === 0
      ? edges
      : edges.filter(
          (edge) => !unlistedDids.has(edge.issuerDid) && !unlistedDids.has(edge.subjectDid),
        );
  const visibleDids = [...allDids].filter((did) => !unlistedDids.has(did));

  const prioritySet = new Set<Did>(extraDids);
  const sortPriority = (a: Did, b: Did) => {
    const pa = prioritySet.has(a) ? 1 : 0;
    const pb = prioritySet.has(b) ? 1 : 0;
    if (pa !== pb) return pb - pa;
    return (degreeByDid.get(b) ?? 0) - (degreeByDid.get(a) ?? 0);
  };

  // Enrich accounts without a Certified profile (e.g. Bluesky-native trusted evaluators)
  // via a single fast public Bluesky batch lookup.
  const bskyCandidates = visibleDids
    .filter((did) => {
      const base = nodeByDid.get(did) ?? issuerSeed.get(did);
      const name = base?.displayName;
      return typeof name !== "string" || !name || name.startsWith("did:");
    })
    .sort(sortPriority)
    .slice(0, BSKY_PROFILE_CAP);

  const bskyByDid = new Map(
    (await getBlueskyProfiles(bskyCandidates)).map((profile) => [profile.did, profile]),
  );

  const handleCandidates =
    resolveHandlesCap > 0
      ? visibleDids
          .filter(
            (did) =>
              !(
                nodeByDid.get(did)?.handle ??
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

  const nodes: GraphNode[] = visibleDids.map((did) => {
    const base = nodeByDid.get(did) ?? issuerSeed.get(did);
    const bsky = bskyByDid.get(did);
    const handle = handleByDid.get(did) ?? base?.handle ?? bsky?.handle ?? null;
    const certName =
      typeof base?.displayName === "string" &&
      base.displayName &&
      !base.displayName.startsWith("did:")
        ? base.displayName
        : null;
    const displayName =
      trimBounded(certName ?? bsky?.displayName ?? handle, MAX_DISPLAY_NAME_CHARS) ?? did;
    return {
      did,
      handle,
      displayName,
      avatarUrl: base?.avatarUrl ?? bsky?.avatarUrl ?? null,
      isOrganization: base?.isOrganization ?? false,
    };
  });

  return { nodes, edges: visibleEdges, truncatedKinds };
}

// upstream: api-portfolio-network
/** Initial /graph snapshot: all endorsements, awards, and recognitions + trusted evaluators. */
export async function getNetworkGraphData(): Promise<NetworkGraphData> {
  "use cache: remote";
  cacheTag(tags.networkGraph(), tags.list(TRUSTED_EVALUATORS_URI));

  // Read the trusted-evaluators list via `fetchOrNull` (not `"use cache"` helpers
  // so we never nest 60s `public` cache inside `"use cache: remote"`, and not
  // `getIndexedList` so an API outage throws instead of caching `trustedDids: []`).
  // Fall back to the owner's PDS when the indexer doesn't have it indexed.
  const body = await fetchOrNull(org.hypercerts.collection.getCollection, {
    params: { uri: TRUSTED_EVALUATORS_URI as AtUri },
  });
  const rawDids = body
    ? [...new Set(itemUrisOf(body.collection.record).map((uri) => uri.split("/")[2]))]
    : await readTrustedEvaluatorDidsFromPds({ strict: true }).catch(
        softFail(null, "[network-graph] trusted evaluators' PDS read failed"),
      );
  // A PDS that is down mustn't take the graph with it: keep it briefly, without the list.
  if (rawDids) cacheLife("hours");
  else cacheLife("minutes");
  const trustedDids = (rawDids ?? []).filter((did): did is Did => Boolean(did) && isDid(did));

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
