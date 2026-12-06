// Cached network-wide trust & recognition graph assembly for /graph.
// Loads endorsement, award, and recognition upfront (fast, 100% complete),
// while high-volume kinds (participation, certification) can be loaded on
// demand via getNetworkGraphKindData() when toggled on.
import "server-only";

import { app } from "@hypercerts-org/api";
import { cacheLife, cacheTag } from "next/cache";
import { logError } from "@/lib/log";
import type {
  GraphBadgeKind,
  GraphEdge,
  GraphNode,
  NetworkGraphData,
} from "@/lib/network/graph-model";
import { readPages } from "@/lib/read-pages";
import { getTrustedEvaluatorDids } from "@/lib/views-service";
import { tags } from "../cache";
import { awardSubject, didOf, formatDate, toActorCard } from "../views";
import { api, chunks, type Did, read, withHandles } from "./client";

/** Loaded on initial /graph visit: all endorsements, awards, and recognitions. */
const INITIAL_GRAPH_KINDS: readonly GraphBadgeKind[] = ["endorsement", "award", "recognition"];

/**
 * Per-kind page ceilings (100 awards per page):
 * - Endorsements get a 20,000-record cap so 100% of endorsements are always loaded.
 * - High-volume certifications are capped at 2,500 so on-demand loads stay fast.
 */
const MAX_PAGES_BY_KIND: Record<GraphBadgeKind, number> = {
  endorsement: 200,
  award: 50,
  recognition: 50,
  participation: 30,
  certification: 25,
};

/** Resolve verified `@handle`s via DID docs for priority accounts. */
const HANDLE_RESOLVE_CAP = 350;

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
  extraDids: readonly string[] = [],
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
  const issuerSeed = new Map<string, GraphNode>();
  const allDids = new Set<string>(extraDids);
  const degreeByDid = new Map<string, number>();
  const seenEdgeUris = new Set<string>();
  const edges: GraphEdge[] = [];

  for (const { kind, page } of kindResults) {
    if (page.more) truncatedKinds.push(kind);

    for (const award of page.items) {
      if (award.responseStatus === "rejected" || seenEdgeUris.has(award.uri)) continue;
      const issuerDid = award.author.did;
      const subjectRaw = awardSubject(award.record.subject);
      if (!subjectRaw) continue;
      const subjectDid = subjectRaw.startsWith("did:")
        ? subjectRaw
        : subjectRaw.startsWith("at://")
          ? didOf(subjectRaw)
          : null;
      if (!subjectDid || subjectDid === issuerDid) continue;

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
      api
        .call(app.certified.actor.getActors, { actors: batch as Did[] }, read())
        .catch(() => ({ actors: [] })),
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

  const handleCandidates =
    resolveHandlesCap > 0
      ? [...allDids]
          .sort((a, b) => (degreeByDid.get(b) ?? 0) - (degreeByDid.get(a) ?? 0))
          .slice(0, resolveHandlesCap)
      : [];

  const handleByDid = new Map<string, string | null>();
  if (handleCandidates.length > 0) {
    const cardsForHandles = handleCandidates.map((did) => {
      const base = hydratedByDid.get(did) ?? issuerSeed.get(did);
      return {
        did,
        handle: base?.handle ?? null,
        displayName: base?.displayName ?? did,
        description: null,
        avatarUrl: base?.avatarUrl ?? null,
        isOrganization: base?.isOrganization ?? false,
      };
    });
    const resolved = await withHandles(cardsForHandles);
    for (const c of resolved) handleByDid.set(c.did, c.handle);
  }

  const nodes: GraphNode[] = [...allDids].map((did) => {
    const base = hydratedByDid.get(did) ?? issuerSeed.get(did);
    return {
      did,
      handle: handleByDid.get(did) ?? base?.handle ?? null,
      displayName: base?.displayName ?? did,
      avatarUrl: base?.avatarUrl ?? null,
      isOrganization: base?.isOrganization ?? false,
    };
  });

  return { nodes, edges, truncatedKinds };
}

/** Initial /graph snapshot: all endorsements, awards, and recognitions + trusted evaluators. */
export async function getNetworkGraphData(): Promise<NetworkGraphData> {
  "use cache: remote";
  cacheLife("hours");
  cacheTag(tags.explore());

  const trustedDids = await getTrustedEvaluatorDids().catch((err) => {
    logError("[network-graph] trusted evaluators lookup failed", err);
    return [] as string[];
  });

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

/** On-demand cached loader for high-volume badge kinds (`participation`, `certification`). */
export async function getNetworkGraphKindData(
  kind: "participation" | "certification",
): Promise<NetworkGraphKindSlice> {
  "use cache: remote";
  cacheLife("hours");
  cacheTag(tags.explore());

  const { nodes, edges, truncatedKinds } = await assembleKinds([kind], [], 120);
  return {
    kind,
    nodes,
    edges,
    truncated: truncatedKinds.includes(kind),
  };
}
