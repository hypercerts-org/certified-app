// Cached network-wide trust & recognition graph assembly for /graph.
// Fetches each badge kind in its own parallel scan so high-volume kinds
// (such as certifications) can never crowd out or truncate endorsements.
import "server-only";

import { app } from "@hypercerts-org/api";
import { cacheLife, cacheTag } from "next/cache";
import { logError } from "@/lib/log";
import {
  GRAPH_BADGE_KINDS,
  type GraphBadgeKind,
  type GraphEdge,
  type GraphNode,
  type NetworkGraphData,
} from "@/lib/network/graph-model";
import { readPages } from "@/lib/read-pages";
import { getTrustedEvaluatorDids } from "@/lib/views-service";
import { tags } from "../cache";
import { awardSubject, didOf, formatDate, toActorCard } from "../views";
import { api, chunks, type Did, read, withHandles } from "./client";

/**
 * Per-kind page ceilings (100 awards per page):
 * - Endorsements get a 20,000-record cap so 100% of endorsements are always loaded.
 * - High-volume certifications are capped at 2,500 so cold loads stay fast.
 */
const MAX_PAGES_BY_KIND: Record<GraphBadgeKind, number> = {
  endorsement: 200,
  award: 50,
  recognition: 50,
  participation: 30,
  certification: 25,
};

/** Resolve verified `@handle`s via DID docs for priority accounts (all endorsement/award/recognition nodes + hubs). */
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

export async function getNetworkGraphData(): Promise<NetworkGraphData> {
  "use cache: remote";
  cacheLife("hours");
  cacheTag(tags.explore());

  const [kindResults, trustedDids] = await Promise.all([
    Promise.all(
      GRAPH_BADGE_KINDS.map(async (kind) => ({
        kind,
        page: await fetchKindAwards(kind),
      })),
    ),
    getTrustedEvaluatorDids().catch((err) => {
      logError("[network-graph] trusted evaluators lookup failed", err);
      return [] as string[];
    }),
  ]);

  const truncatedKinds: GraphBadgeKind[] = [];
  const issuerSeed = new Map<string, GraphNode>();
  const allDids = new Set<string>();
  const priorityHandleDids = new Set<string>(trustedDids);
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

      if (kind === "endorsement" || kind === "award" || kind === "recognition") {
        priorityHandleDids.add(issuerDid);
        priorityHandleDids.add(subjectDid);
      }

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

  for (const did of trustedDids) allDids.add(did);

  // Fast batch profile/avatar hydration via `getActors` (100 DIDs per call, no per-DID HTTP fan-out).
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

  // Attach verified `@handle`s for priority nodes (all endorsement/award/recognition nodes + top hubs).
  const handleCandidates = [...allDids]
    .sort((a, b) => {
      const pa = Number(priorityHandleDids.has(a));
      const pb = Number(priorityHandleDids.has(b));
      if (pa !== pb) return pb - pa;
      return (degreeByDid.get(b) ?? 0) - (degreeByDid.get(a) ?? 0);
    })
    .slice(0, HANDLE_RESOLVE_CAP);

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
  const resolvedHandles = await withHandles(cardsForHandles);
  const handleByDid = new Map(resolvedHandles.map((c) => [c.did, c.handle]));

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

  return {
    nodes,
    edges,
    trustedDids,
    truncatedKinds,
  };
}
