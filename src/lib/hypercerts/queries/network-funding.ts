// Cached network-wide funding dataset for /funding:
// - Track 1: curated partner funding platforms fetched in parallel (authoritative, immune to flooding)
// - Track 2: bounded non-platform community scan with per-author cap + counterparty confirmation pass
// - Delegates pure classification & compact encoding (< 2 MB) to network-funding-encode.ts.
import "server-only";

import { org } from "@hypercerts-org/api";
import { cacheLife, cacheTag } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { getHandlesBounded } from "@/lib/identity";
import { logError } from "@/lib/log";
import type { NetworkFundingDataset } from "@/lib/network/funding-types";
import { readPages } from "@/lib/read-pages";
import { isAtUri, isDid } from "@/lib/validate";
import { tags } from "../cache";
import {
  isTrustedFundingPlatform,
  type Receipt,
  TRUSTED_FUNDING_PLATFORMS,
  toReceipt,
} from "../views";
import { actorCards } from "./actors";
import { api, type Did, read } from "./client";
import {
  buildNetworkFundingDataset,
  effectiveRecipientOf,
  type RawReceiptView,
} from "./network-funding-encode";
import { resolveRecordTitles } from "./work";

const PLATFORM_MAX_PAGES = 200;
const COMMUNITY_MAX_PAGES = 30;
const COUNTERPARTY_MAX_SENDERS = 50;
const COUNTERPARTY_MAX_PAGES = 5;
const MAX_RECEIPTS_PER_AUTHOR = 200;
const MAX_HYDRATED_ACTORS = 350;
const HANDLE_RESOLVE_CAP = 120;

async function fetchPlatformTracks(): Promise<{
  views: RawReceiptView[];
  truncated: boolean;
  partialError: boolean;
  succeeded: number;
}> {
  const results = await Promise.all(
    TRUSTED_FUNDING_PLATFORMS.map(async (platformDid) => {
      try {
        // upstream: api-funding-sums
        const { items, more } = await readPages(
          async (cursor) => {
            const out = await api.call(
              org.hypercerts.funding.listReceipts,
              { authors: [platformDid], limit: 100, cursor, sortDirection: "desc" },
              read(),
            );
            return { items: out.receipts, cursor: out.cursor };
          },
          { pages: PLATFORM_MAX_PAGES },
        );
        return { items, more, failed: false };
      } catch (err) {
        unstable_rethrow(err);
        logError("[network-funding] platform scan failed", err, { platformDid });
        return { items: [] as RawReceiptView[], more: false, failed: true };
      }
    }),
  );

  const views: RawReceiptView[] = [];
  let truncated = false;
  let partialError = false;
  let succeeded = 0;
  for (const res of results) {
    if (res.failed) {
      partialError = true;
      continue;
    }
    succeeded += 1;
    views.push(...res.items);
    if (res.more) truncated = true;
  }
  return { views, truncated, partialError, succeeded };
}

async function fetchCommunityTrack(): Promise<{
  views: RawReceiptView[];
  truncated: boolean;
  partialError: boolean;
}> {
  const perAuthor = new Map<string, number>();
  try {
    // upstream: api-funding-sums
    const { items, more } = await readPages(
      async (cursor) => {
        const out = await api.call(
          org.hypercerts.funding.listReceipts,
          { limit: 100, cursor, sortDirection: "desc" },
          read(),
        );
        const kept: RawReceiptView[] = [];
        for (const view of out.receipts) {
          const authorDid = view.author?.did;
          if (!authorDid || !isDid(authorDid) || isTrustedFundingPlatform(authorDid)) continue;
          const seen = perAuthor.get(authorDid) ?? 0;
          if (seen >= MAX_RECEIPTS_PER_AUTHOR) continue;
          perAuthor.set(authorDid, seen + 1);
          kept.push(view);
        }
        return { items: kept, cursor: out.cursor };
      },
      { pages: COMMUNITY_MAX_PAGES },
    );
    return { views: items, truncated: more, partialError: false };
  } catch (err) {
    unstable_rethrow(err);
    logError("[network-funding] community scan failed", err);
    return { views: [], truncated: true, partialError: true };
  }
}

async function fetchCounterpartyConfirmations(
  parsed: readonly Receipt[],
): Promise<RawReceiptView[]> {
  const senderDids = new Set<Did>();
  for (const r of parsed) {
    if (isTrustedFundingPlatform(r.recorderDid)) continue;
    const recipient = effectiveRecipientOf(r);
    if (!recipient || r.recorderDid !== recipient) continue;
    if (
      r.from.kind === "account" &&
      isDid(r.from.did) &&
      r.from.did !== recipient &&
      !isTrustedFundingPlatform(r.from.did)
    ) {
      senderDids.add(r.from.did as Did);
      if (senderDids.size >= COUNTERPARTY_MAX_SENDERS) break;
    }
  }
  if (senderDids.size === 0) return [];
  try {
    // upstream: api-funding-sums
    const { items } = await readPages(
      async (cursor) => {
        const out = await api.call(
          org.hypercerts.funding.listReceipts,
          { authors: [...senderDids], limit: 100, cursor, sortDirection: "desc" },
          read(),
        );
        return { items: out.receipts, cursor: out.cursor };
      },
      { pages: COUNTERPARTY_MAX_PAGES },
    );
    return items;
  } catch (err) {
    unstable_rethrow(err);
    logError("[network-funding] counterparty confirmation scan failed", err);
    return [];
  }
}

function collectHydrationTargets(rawViews: readonly RawReceiptView[]): {
  didsToHydrate: string[];
  projectUris: string[];
} {
  const recipientScores = new Map<string, number>();
  const donorScores = new Map<string, number>();
  const projectScores = new Map<string, number>();
  const seenUris = new Set<string>();

  for (const view of rawViews) {
    if (!view.uri || seenUris.has(view.uri)) continue;
    seenUris.add(view.uri);
    let r: Receipt;
    try {
      r = toReceipt(view);
    } catch {
      continue;
    }
    const weight = r.value !== null && Number.isFinite(r.value) && r.value > 0 ? r.value : 1;
    if (r.to.kind === "account" && isDid(r.to.did)) {
      recipientScores.set(r.to.did, (recipientScores.get(r.to.did) ?? 0) + weight);
    }
    if (r.from.kind === "account" && isDid(r.from.did)) {
      donorScores.set(r.from.did, (donorScores.get(r.from.did) ?? 0) + weight);
    }
    if (r.forUri && isAtUri(r.forUri)) {
      projectScores.set(r.forUri, (projectScores.get(r.forUri) ?? 0) + weight);
    }
  }

  const dids: string[] = [];
  const added = new Set<string>();
  const push = (did: string) => {
    if (dids.length >= MAX_HYDRATED_ACTORS || added.has(did)) return;
    added.add(did);
    dids.push(did);
  };
  for (const did of TRUSTED_FUNDING_PLATFORMS) push(did);
  for (const [did] of [...recipientScores.entries()].sort((a, b) => b[1] - a[1])) push(did);
  for (const [did] of [...donorScores.entries()].sort((a, b) => b[1] - a[1])) push(did);

  const projectUris = [...projectScores.entries()].sort((a, b) => b[1] - a[1]).map(([uri]) => uri);

  return { didsToHydrate: dids, projectUris };
}

export async function getNetworkFundingData(): Promise<NetworkFundingDataset> {
  // upstream: api-funding-sums
  "use cache: remote";
  cacheTag(tags.networkFunding());

  const [platformTrack, communityTrack] = await Promise.all([
    fetchPlatformTracks(),
    fetchCommunityTrack(),
  ]);

  if (platformTrack.succeeded === 0 && communityTrack.views.length === 0) {
    throw new Error("Unable to read funding receipts from the Hypercerts API.");
  }

  const communityParsed: Receipt[] = [];
  for (const view of communityTrack.views) {
    try {
      communityParsed.push(toReceipt(view));
    } catch {
      // Malformed items are logged and skipped during buildNetworkFundingDataset.
    }
  }
  const counterpartyViews = await fetchCounterpartyConfirmations(communityParsed);

  const rawViews = [...platformTrack.views, ...communityTrack.views, ...counterpartyViews];
  const { didsToHydrate, projectUris } = collectHydrationTargets(rawViews);

  let titleError = false;
  const [hydratedActors, resolvedHandles, resolvedTitles] = await Promise.all([
    actorCards(didsToHydrate, false),
    getHandlesBounded(didsToHydrate.slice(0, HANDLE_RESOLVE_CAP)),
    resolveRecordTitles(projectUris).catch((err) => {
      unstable_rethrow(err);
      logError("[network-funding] project title resolution failed", err);
      titleError = true;
      return new Map<string, { title: string; href: string; imageUrl: string | null }>();
    }),
  ]);

  const partialError = platformTrack.partialError || communityTrack.partialError || titleError;
  const dataset = buildNetworkFundingDataset({
    rawViews,
    hydratedActors,
    resolvedHandles,
    resolvedTitles,
    platformTruncated: platformTrack.truncated,
    communityTruncated: communityTrack.truncated,
    partialError,
  });

  if (partialError || platformTrack.truncated) {
    cacheLife({ stale: 60, revalidate: 120, expire: 300 });
  } else {
    cacheLife("hours");
  }

  return dataset;
}
