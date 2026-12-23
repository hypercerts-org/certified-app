// Pure client-safe decoding, filtering, aggregation, and auto-binned timeline
// calculations for the /funding network explorer.

import { nameOf, shortPartyText } from "@/lib/format";
import {
  type AccountFundingRank,
  type CurrencyBucket,
  type DecodedFundingDataset,
  type DecodedReceipt,
  DEFAULT_CONFIRM_ROLES,
  type FundingActor,
  type FundingFilter,
  type FundingProject,
  type FundingProvenance,
  type FundingSummary,
  type NetworkFundingDataset,
  PROV_CODES,
  type ProjectFundingAggregate,
} from "./funding-types";

const SECONDS_PER_DAY = 86_400;
const DAYS_IN_30D = 30;
const DAYS_IN_90D = 90;

function partyKindName(code: 0 | 1 | 2): "anonymous" | "account" | "text" {
  if (code === 1) return "account";
  if (code === 2) return "text";
  return "anonymous";
}

export function decodeFundingDataset(dataset: NetworkFundingDataset): DecodedFundingDataset {
  const actors: FundingActor[] = dataset.actors.map((tuple) => {
    if (tuple.length < 2) {
      return {
        did: tuple[0],
        handle: null,
        displayName: tuple[0],
        avatarUrl: null,
        isOrganization: false,
      };
    }
    return {
      did: tuple[0],
      handle: tuple[1] ?? null,
      displayName: tuple[2] ?? tuple[0],
      avatarUrl: tuple[3] ?? null,
      isOrganization: tuple[4] === 1,
    };
  });
  const actorByDid = new Map<string, FundingActor>();
  for (const actor of actors) actorByDid.set(actor.did, actor);

  const projects: FundingProject[] = dataset.projects.map(([uri, title, href, imageUrl]) => ({
    uri,
    title,
    href,
    imageUrl,
  }));
  const projectByUri = new Map<string, FundingProject>();
  for (const project of projects) projectByUri.set(project.uri, project);

  const platforms = dataset.platforms
    .map((p) => ({ did: actors[p.actorIdx]?.did ?? "", label: p.label }))
    .filter((p) => p.did.length > 0);
  const platformLabelByDid = new Map<string, string>(platforms.map((p) => [p.did, p.label]));

  const receipts: DecodedReceipt[] = [];
  for (const tuple of dataset.receipts) {
    const [
      rkey,
      recorderIdx,
      provCode,
      fromKindCode,
      fromRef,
      toKindCode,
      toRef,
      projIdx,
      value,
      curIdx,
      unixSec,
    ] = tuple;
    const recorder = actors[recorderIdx];
    const currency = dataset.currencies[curIdx];
    if (!recorder || !currency || !Number.isFinite(value) || value <= 0) continue;

    const fromKind = partyKindName(fromKindCode);
    const fromKey =
      fromKind === "account"
        ? (actors[fromRef]?.did ?? null)
        : fromKind === "text"
          ? (dataset.partyTexts[fromRef] ?? null)
          : null;

    const toKind = partyKindName(toKindCode);
    const toKey =
      toKind === "account"
        ? (actors[toRef]?.did ?? null)
        : toKind === "text"
          ? (dataset.partyTexts[toRef] ?? null)
          : null;

    const project = projIdx >= 0 ? projects[projIdx] : undefined;
    receipts.push({
      rkey,
      recorderDid: recorder.did,
      recorderIdx,
      provenance: PROV_CODES[provCode] ?? "other",
      fromKind,
      fromKey,
      fromActorIdx: fromKind === "account" ? fromRef : -1,
      toKind,
      toKey,
      toActorIdx: toKind === "account" ? toRef : -1,
      projectIdx: project ? projIdx : -1,
      projectUri: project?.uri ?? null,
      value,
      currency,
      unixSec,
    });
  }

  return {
    actors,
    actorByDid,
    projects,
    projectByUri,
    currencies: dataset.currencies,
    platforms,
    platformLabelByDid,
    receipts,
    unlistedTokenCount: dataset.unlistedTokenCount,
    inKindCount: dataset.inKindCount,
    platformTruncated: dataset.platformTruncated,
    communityTruncated: dataset.communityTruncated,
    counterpartyTruncated: dataset.counterpartyTruncated,
    partialError: dataset.partialError,
  };
}

export function isDefaultConfirmSelection(
  roles: ReadonlySet<FundingProvenance>,
  platforms: ReadonlySet<string>,
): boolean {
  if (platforms.size > 0) return false;
  if (roles.size !== DEFAULT_CONFIRM_ROLES.length) return false;
  return DEFAULT_CONFIRM_ROLES.every((role) => roles.has(role));
}

/** Monotonic truncation check per provenance track: adding a role never drops a `+` marker. */
export function isActiveFilterTruncated(
  decoded: DecodedFundingDataset,
  roles: ReadonlySet<FundingProvenance>,
): boolean {
  if (decoded.platformTruncated && roles.has("platform")) return true;
  if (decoded.counterpartyTruncated && roles.has("both")) return true;
  if (
    decoded.communityTruncated &&
    (roles.has("sender") || roles.has("recipient") || roles.has("other"))
  ) {
    return true;
  }
  return false;
}

function matchesQuery(r: DecodedReceipt, q: string, decoded: DecodedFundingDataset): boolean {
  const proj = r.projectIdx >= 0 ? decoded.projects[r.projectIdx] : undefined;
  const fromActor = r.fromActorIdx >= 0 ? decoded.actors[r.fromActorIdx] : undefined;
  const toActor = r.toActorIdx >= 0 ? decoded.actors[r.toActorIdx] : undefined;
  const recActor = decoded.actors[r.recorderIdx];
  const platformLabel = decoded.platformLabelByDid.get(r.recorderDid);
  const haystack = [
    proj?.title,
    fromActor ? nameOf(fromActor) : null,
    fromActor?.handle,
    r.fromKind === "text" ? r.fromKey : null,
    toActor ? nameOf(toActor) : null,
    toActor?.handle,
    r.toKind === "text" ? r.toKey : null,
    platformLabel,
    recActor ? nameOf(recActor) : null,
    recActor?.handle,
    r.currency,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  return haystack.includes(q);
}

export function filterFundingReceipts(
  decoded: DecodedFundingDataset,
  filter: FundingFilter,
  nowSec = Math.floor(Date.now() / 1000),
): {
  inCurrency: DecodedReceipt[];
  currencies: CurrencyBucket[];
  otherCurrencies: CurrencyBucket[];
  roleCounts: Record<FundingProvenance, number>;
  platformCounts: Record<string, number>;
} {
  const cutoff =
    filter.range === "30d"
      ? nowSec - DAYS_IN_30D * SECONDS_PER_DAY
      : filter.range === "90d"
        ? nowSec - DAYS_IN_90D * SECONDS_PER_DAY
        : 0;
  const q = filter.query.trim().toLowerCase();

  const roleCounts: Record<FundingProvenance, number> = {
    platform: 0,
    both: 0,
    sender: 0,
    recipient: 0,
    other: 0,
  };
  const platformCounts: Record<string, number> = {};
  const currencyMap = new Map<string, { total: number; count: number }>();
  const inCurrency: DecodedReceipt[] = [];

  for (const r of decoded.receipts) {
    if (cutoff > 0 && r.unixSec < cutoff) continue;
    if (filter.projectUri && r.projectUri !== filter.projectUri) continue;
    if (filter.actorKey && r.fromKey !== filter.actorKey && r.toKey !== filter.actorKey) continue;
    if (q && !matchesQuery(r, q, decoded)) continue;

    // Role & platform counts reflect the active currency + time/entity filters so
    // chip counts match what toggling each chip adds or removes.
    if (r.currency === filter.currency) {
      roleCounts[r.provenance] += 1;
      if (r.provenance === "platform") {
        platformCounts[r.recorderDid] = (platformCounts[r.recorderDid] ?? 0) + 1;
      }
    }

    if (r.provenance === "platform") {
      if (!filter.roles.has("platform")) continue;
      if (filter.platforms.size > 0 && !filter.platforms.has(r.recorderDid)) continue;
    } else if (!filter.roles.has(r.provenance)) {
      continue;
    }

    const bucket = currencyMap.get(r.currency) ?? { total: 0, count: 0 };
    bucket.count += 1;
    bucket.total += r.value;
    currencyMap.set(r.currency, bucket);

    if (r.currency === filter.currency) {
      inCurrency.push(r);
    }
  }

  const currencies: CurrencyBucket[] = [...currencyMap.entries()]
    .map(([currency, stats]) => ({ currency, ...stats }))
    .sort((a, b) => b.count - a.count || b.total - a.total);

  const otherCurrencies = currencies.filter((c) => c.currency !== filter.currency);

  return { inCurrency, currencies, otherCurrencies, roleCounts, platformCounts };
}

export function summarizeReceipts(receipts: readonly DecodedReceipt[]): FundingSummary {
  let total = 0;
  let anonymousGifts = 0;
  const donors = new Set<string>();
  const fundedProjects = new Set<string>();
  for (const r of receipts) {
    total += r.value;
    if (r.fromKind === "anonymous") anonymousGifts += 1;
    else if (r.fromKey) donors.add(r.fromKey);
    if (r.projectUri) fundedProjects.add(r.projectUri);
  }
  return {
    total,
    gifts: receipts.length,
    projects: fundedProjects.size,
    namedDonors: donors.size,
    anonymousGifts,
  };
}

export function aggregateByProject(
  receipts: readonly DecodedReceipt[],
  projects: readonly FundingProject[],
): ProjectFundingAggregate[] {
  const byIdx = new Map<
    number,
    {
      total: number;
      gifts: number;
      donors: Set<string>;
      anonymousGifts: number;
      byDay: Map<string, number>;
    }
  >();

  for (const r of receipts) {
    if (r.projectIdx < 0) continue;
    let agg = byIdx.get(r.projectIdx);
    if (!agg) {
      agg = { total: 0, gifts: 0, donors: new Set(), anonymousGifts: 0, byDay: new Map() };
      byIdx.set(r.projectIdx, agg);
    }
    agg.total += r.value;
    agg.gifts += 1;
    if (r.fromKind === "anonymous") agg.anonymousGifts += 1;
    else if (r.fromKey) agg.donors.add(r.fromKey);
    if (r.unixSec > 0) {
      const day = new Date(r.unixSec * 1000).toISOString().slice(0, 10);
      agg.byDay.set(day, (agg.byDay.get(day) ?? 0) + r.value);
    }
  }

  return [...byIdx.entries()]
    .map(([idx, agg]) => {
      const meta = projects[idx];
      const sortedDays = [...agg.byDay.entries()].sort((a, b) => a[0].localeCompare(b[0]));
      return {
        uri: meta?.uri ?? "",
        title: meta?.title ?? "Untitled project",
        href: meta?.href ?? "#",
        imageUrl: meta?.imageUrl ?? null,
        total: agg.total,
        gifts: agg.gifts,
        namedDonors: agg.donors.size,
        anonymousGifts: agg.anonymousGifts,
        sparkline: sortedDays.map(([, v]) => v),
      };
    })
    .filter((item) => item.uri.length > 0)
    .sort((a, b) => b.total - a.total || b.gifts - a.gifts);
}

export function aggregateAccounts(
  receipts: readonly DecodedReceipt[],
  actorByDid: ReadonlyMap<string, FundingActor>,
  side: "from" | "to",
): AccountFundingRank[] {
  const byKey = new Map<
    string,
    { isAccount: boolean; total: number; gifts: number; projects: Set<string> }
  >();

  for (const r of receipts) {
    const kind = side === "from" ? r.fromKind : r.toKind;
    const key = side === "from" ? r.fromKey : r.toKey;
    if (kind === "anonymous" || !key) continue;
    let agg = byKey.get(key);
    if (!agg) {
      agg = { isAccount: kind === "account", total: 0, gifts: 0, projects: new Set() };
      byKey.set(key, agg);
    }
    agg.total += r.value;
    agg.gifts += 1;
    if (r.projectUri) agg.projects.add(r.projectUri);
  }

  return [...byKey.entries()]
    .map(([key, agg]) => {
      const actor = agg.isAccount ? actorByDid.get(key) : undefined;
      return {
        key,
        isAccount: agg.isAccount,
        isOrganization: Boolean(actor?.isOrganization),
        label: actor ? nameOf(actor) : shortPartyText(key),
        handle: actor?.handle ?? null,
        avatarUrl: actor?.avatarUrl ?? null,
        total: agg.total,
        gifts: agg.gifts,
        projectCount: agg.projects.size,
      };
    })
    .sort((a, b) => b.total - a.total || b.gifts - a.gifts);
}
