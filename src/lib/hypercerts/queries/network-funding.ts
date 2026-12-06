// Cached network-wide funding dataset for /funding: all receipts, multi-currency
// totals, dynamic platform recorders, actor cards, and funded project metadata.
import "server-only";

import { org } from "@hypercerts-org/api";
import { cacheLife, cacheTag } from "next/cache";
import { logError } from "@/lib/log";
import {
  classifyReceiptProvenance,
  type CompactFundingReceipt,
  type FundingActorSummary,
  type FundingProjectSummary,
  type NetworkFundingData,
} from "@/lib/network/funding-model";
import { tags } from "../cache";
import { toActorCard, toReceipt } from "../views";
import { actorCards } from "./actors";
import { api, read } from "./client";
import { resolveRecordTitles } from "./work";

/** Up to 12,000 receipts (120 pages × 100), bounded by a 25s scan budget so cold loads never stall. */
const NETWORK_FUNDING_PAGES = 120;
const NETWORK_FUNDING_SCAN_BUDGET_MS = 25_000;
/** Cap full DID hydration on the funding page so thousands of one-off donors never stall cold load. */
const MAX_HYDRATED_ACTORS = 350;

export async function getNetworkFundingData(): Promise<NetworkFundingData> {
  "use cache: remote";
  cacheLife("hours");
  cacheTag(tags.explore());

  const rawViews: Parameters<typeof toReceipt>[0][] = [];
  let cursor: string | undefined;
  let truncated = false;
  const deadline = Date.now() + NETWORK_FUNDING_SCAN_BUDGET_MS;

  for (let page = 0; page < NETWORK_FUNDING_PAGES; page++) {
    if (page > 0 && Date.now() >= deadline) {
      truncated = true;
      break;
    }
    try {
      const out = await api.call(
        org.hypercerts.funding.listReceipts,
        { limit: 100, cursor, sortDirection: "desc" },
        read(),
      );
      rawViews.push(...out.receipts);
      if (!out.cursor || out.cursor === cursor) break;
      cursor = out.cursor;
      if (page === NETWORK_FUNDING_PAGES - 1) truncated = true;
    } catch (err) {
      // Never cache a broken initial read; if a deeper page times out after
      // collecting receipts, return the partial snapshot marked truncated.
      if (rawViews.length === 0) throw err;
      logError("[network-funding] pagination stopped early", err, {
        page,
        collected: rawViews.length,
      });
      truncated = true;
      break;
    }
  }

  const recorderSeed = new Map<string, FundingActorSummary>();
  const platformCounts = new Map<string, number>();
  const currencyMap = new Map<string, { total: number; count: number }>();
  const priorityDids = new Set<string>();
  const donorTotals = new Map<string, number>();
  const forUris = new Set<string>();
  const receipts: CompactFundingReceipt[] = [];

  for (const view of rawViews) {
    const r = toReceipt(view);
    if (!recorderSeed.has(view.author.did)) {
      const card = toActorCard(view.author);
      recorderSeed.set(view.author.did, {
        did: card.did,
        handle: card.handle,
        displayName: card.displayName,
        avatarUrl: card.avatarUrl,
        isOrganization: Boolean(card.isOrganization),
      });
    }

    const fromDid = r.from.kind === "account" ? r.from.did : null;
    const toDid = r.to.kind === "account" ? r.to.did : null;
    const provenance = classifyReceiptProvenance(r.recorderDid, fromDid, toDid);

    priorityDids.add(r.recorderDid);
    if (toDid) priorityDids.add(toDid);
    if (fromDid) {
      donorTotals.set(fromDid, (donorTotals.get(fromDid) ?? 0) + (r.value ?? 0));
    }
    if (provenance === "platform") {
      platformCounts.set(r.recorderDid, (platformCounts.get(r.recorderDid) ?? 0) + 1);
    }
    if (r.forUri) forUris.add(r.forUri);

    const cur = (r.currency ?? "USD").toUpperCase();
    const curBucket = currencyMap.get(cur) ?? { total: 0, count: 0 };
    curBucket.count += 1;
    if (r.value !== null) curBucket.total += r.value;
    currencyMap.set(cur, curBucket);

    receipts.push({
      uri: r.uri,
      recorderDid: r.recorderDid,
      provenance,
      fromKind: r.from.kind,
      fromKey:
        r.from.kind === "account" ? r.from.did : r.from.kind === "text" ? r.from.value : null,
      toKind: r.to.kind,
      toKey: r.to.kind === "account" ? r.to.did : r.to.kind === "text" ? r.to.value : null,
      forUri: r.forUri,
      value: r.value,
      currency: r.currency ? r.currency.toUpperCase() : null,
      amount: r.amount,
      date: r.date,
      stamp: r.stamp,
      time: r.time,
      type: r.type,
      network: r.network,
      txShort: r.transaction?.short ?? null,
      txHref: r.transaction?.href ?? null,
      notes: r.notes,
    });
  }

  // Hydrate all recorders, recipients, and top named funders up to MAX_HYDRATED_ACTORS.
  const topDonors = [...donorTotals.entries()].sort((a, b) => b[1] - a[1]).map(([did]) => did);
  const didsToHydrate = [...priorityDids];
  for (const did of topDonors) {
    if (didsToHydrate.length >= MAX_HYDRATED_ACTORS) break;
    if (!priorityDids.has(did)) didsToHydrate.push(did);
  }

  const [hydratedActors, resolvedTitles] = await Promise.all([
    actorCards(didsToHydrate),
    resolveRecordTitles([...forUris]),
  ]);

  const actors: Record<string, FundingActorSummary> = {};
  for (const [did, seeded] of recorderSeed) {
    actors[did] = seeded;
  }
  for (const [did, card] of hydratedActors) {
    actors[did] = {
      did: card.did,
      handle: card.handle,
      displayName: card.displayName,
      avatarUrl: card.avatarUrl,
      isOrganization: Boolean(card.isOrganization),
    };
  }

  const projects: Record<string, FundingProjectSummary> = {};
  for (const [uri, meta] of resolvedTitles) {
    projects[uri] = {
      uri,
      title: meta.title,
      href: meta.href,
      imageUrl: meta.imageUrl,
    };
  }

  const topPlatforms = [...platformCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([did, count]) => ({ did, count }));

  const currencies = [...currencyMap.entries()]
    .map(([currency, stats]) => ({ currency, ...stats }))
    .sort((a, b) => b.count - a.count || b.total - a.total);

  return {
    receipts,
    actors,
    projects,
    topPlatforms,
    currencies,
    truncated,
  };
}
