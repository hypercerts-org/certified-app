// Cached network-wide trust & recognition graph assembly for /graph.
import "server-only";

import { app } from "@hypercerts-org/api";
import { cacheLife, cacheTag } from "next/cache";
import { logError } from "@/lib/log";
import {
  GRAPH_BADGE_KINDS,
  type GraphEdge,
  type GraphNode,
  type NetworkGraphData,
  normalizeBadgeKind,
} from "@/lib/network/graph-model";
import { readPages } from "@/lib/read-pages";
import { getTrustedEvaluatorDids } from "@/lib/views-service";
import { tags } from "../cache";
import { awardSubject, didOf, formatDate, toActorCard } from "../views";
import { actorCards } from "./actors";
import { api, read } from "./client";

/** Up to 3,000 awards (30 pages × 100); covers the current network cleanly. */
const MAX_GRAPH_PAGES = 30;

export async function getNetworkGraphData(): Promise<NetworkGraphData> {
  "use cache: remote";
  cacheLife("hours");
  cacheTag(tags.explore());

  const [awardsPage, trustedDids] = await Promise.all([
    readPages(
      async (cursor) => {
        const out = await api.call(
          app.certified.badge.listBadgeAwards,
          {
            badgeTypes: [...GRAPH_BADGE_KINDS],
            responses: ["accepted", "unanswered"],
            limit: 100,
            cursor,
          },
          read(),
        );
        return { items: out.badgeAwards, cursor: out.cursor };
      },
      { pages: MAX_GRAPH_PAGES },
    ),
    getTrustedEvaluatorDids().catch((err) => {
      logError("[network-graph] trusted evaluators lookup failed", err);
      return [] as string[];
    }),
  ]);

  const issuerSeed = new Map<string, GraphNode>();
  const allDids = new Set<string>();
  const edges: GraphEdge[] = [];

  for (const award of awardsPage.items) {
    if (award.responseStatus === "rejected") continue;
    const issuerDid = award.author.did;
    const subjectRaw = awardSubject(award.record.subject);
    if (!subjectRaw) continue;
    const subjectDid = subjectRaw.startsWith("did:")
      ? subjectRaw
      : subjectRaw.startsWith("at://")
        ? didOf(subjectRaw)
        : null;
    if (!subjectDid || subjectDid === issuerDid) continue;

    // Seed issuer card inline from the award view so we never lose display data
    // even if a batch lookup misses.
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

    const defRecord = award.badge?.record;
    const kind = normalizeBadgeKind(defRecord?.badgeType);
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

  for (const did of trustedDids) allDids.add(did);

  const hydrated = await actorCards([...allDids]);
  const nodes: GraphNode[] = [...allDids].map((did) => {
    const card = hydrated.get(did);
    if (card) {
      return {
        did: card.did,
        handle: card.handle,
        displayName: card.displayName,
        avatarUrl: card.avatarUrl,
        isOrganization: Boolean(card.isOrganization),
      };
    }
    return (
      issuerSeed.get(did) ?? {
        did,
        handle: null,
        displayName: did,
        avatarUrl: null,
        isOrganization: false,
      }
    );
  });

  return {
    nodes,
    edges,
    trustedDids,
    truncated: awardsPage.more,
  };
}
