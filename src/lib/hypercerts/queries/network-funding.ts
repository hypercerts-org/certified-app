// Cached network-wide funding dataset for /funding:
// - Track 1: curated partner funding platforms fetched in parallel (authoritative, immune to flooding)
// - Track 2: bounded non-platform community scan with per-author cap + shared counterparty lookup
// - Delegates single-pass parsing, classification, and compact encoding to network-funding-encode.ts.
import "server-only";

import { org } from "@hypercerts-org/api";
import { cacheLife, cacheTag } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { getHandlesBounded } from "@/lib/identity";
import { logError } from "@/lib/log";
import type { NetworkFundingDataset } from "@/lib/network/funding-types";
import { readPages } from "@/lib/read-pages";
import { isDid } from "@/lib/validate";
import { tags } from "../cache";
import { isTrustedFundingPlatform, type Receipt, TRUSTED_FUNDING_PLATFORMS } from "../views";
import { actorCards } from "./actors";
import { api, type Did, read } from "./client";
import { readCounterpartyConfirmations } from "./funding";
import {
  classifyNetworkReceipts,
  effectiveRecipientOf,
  encodeNetworkFundingDataset,
  parseUniqueReceiptViews,
  type RawReceiptView,
  selectHydrationTargets,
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

async function fetchCounterpartyReceipts(
  parsed: readonly Receipt[],
): Promise<{ receipts: Receipt[]; truncated: boolean; partialError: boolean }> {
  const candidatePairs = new Set<string>();
  const senderDids = new Set<Did>();
  let sendersCapped = false;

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
      if (senderDids.size >= COUNTERPARTY_MAX_SENDERS && !senderDids.has(r.from.did as Did)) {
        sendersCapped = true;
        continue;
      }
      senderDids.add(r.from.did as Did);
      candidatePairs.add(`${r.from.did}|${recipient}`);
    }
  }
  if (senderDids.size === 0) {
    return { receipts: [], truncated: false, partialError: false };
  }

  const perSender = new Map<string, number>();
  const result = await readCounterpartyConfirmations(
    { authors: [...senderDids] },
    (receipt) => {
      const recipient = effectiveRecipientOf(receipt);
      if (!recipient || !candidatePairs.has(`${receipt.recorderDid}|${recipient}`)) return false;
      const seen = perSender.get(receipt.recorderDid) ?? 0;
      if (seen >= MAX_RECEIPTS_PER_AUTHOR) return false;
      perSender.set(receipt.recorderDid, seen + 1);
      return true;
    },
    COUNTERPARTY_MAX_PAGES,
  );
  return {
    receipts: result.receipts,
    truncated: sendersCapped || result.capped,
    partialError: result.unavailable,
  };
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

  const { receipts: baseReceipts, recorderSeeds } = parseUniqueReceiptViews([
    ...platformTrack.views,
    ...communityTrack.views,
  ]);

  const counterparty = await fetchCounterpartyReceipts(baseReceipts);
  const seenUris = new Set(baseReceipts.map((r) => r.uri));
  const allReceipts = [
    ...baseReceipts,
    ...counterparty.receipts.filter((r) => !seenUris.has(r.uri)),
  ];

  const classified = classifyNetworkReceipts(allReceipts);
  const { didsToHydrate, projectUris } = selectHydrationTargets(classified, MAX_HYDRATED_ACTORS);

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

  const partialError =
    platformTrack.partialError ||
    communityTrack.partialError ||
    counterparty.partialError ||
    titleError;

  const dataset = encodeNetworkFundingDataset({
    classified,
    recorderSeeds,
    hydratedActors,
    resolvedHandles,
    resolvedTitles,
    platformTruncated: platformTrack.truncated,
    communityTruncated: communityTrack.truncated,
    counterpartyTruncated: counterparty.truncated,
    partialError,
  });

  // Degrade cache lifetime only on upstream errors — steady-state page ceilings stay cached for hours.
  if (partialError) {
    cacheLife({ stale: 60, revalidate: 120, expire: 300 });
  } else {
    cacheLife("hours");
  }

  return dataset;
}
