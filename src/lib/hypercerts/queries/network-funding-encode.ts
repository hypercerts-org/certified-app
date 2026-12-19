// Single-pass parsing, provenance classification, verified-first hydration
// selection, and compact < 2 MB encoding for /funding snapshots.
import "server-only";

import { didOf, rkeyOf } from "@/lib/at-uri";
import { trimBounded } from "@/lib/format";
import { logError } from "@/lib/log";
import {
  type CompactActorTuple,
  type CompactProjectTuple,
  type CompactReceiptTuple,
  type FundingPlatformInfo,
  type FundingProvenance,
  isVerifiedProvenance,
  type NetworkFundingDataset,
  type PartyKindCode,
  PROV_CODES,
  type ProvCode,
} from "@/lib/network/funding-types";
import { subjectHref } from "@/lib/routes";
import { isAtUri, isDid } from "@/lib/validate";
import {
  type ClassifiedReceipt,
  classifyFundingReceipts,
  isCountableFundingReceipt,
  isOtherCurrencyReceipt,
  isTrustedFundingPlatform,
  isValidCurrencyCode,
  type Receipt,
  TRUSTED_FUNDING_PLATFORMS,
  toActorCard,
  toReceipt,
  trustedFundingPlatformName,
} from "../views";

export type RawReceiptView = Parameters<typeof toReceipt>[0];
type ActorSeed = {
  did: string;
  handle: string | null;
  displayName: string;
  avatarUrl: string | null;
  isOrganization: boolean;
};

const MAX_STRING_CHARS = 120;
const MAX_TOTAL_RECEIPTS = 25_000;
const MAX_SANE_UNIX_SEC = Math.floor(Date.UTC(2100, 0, 1) / 1000);

const PROV_CODE_BY_ROLE = new Map<FundingProvenance, ProvCode>(
  PROV_CODES.map((role, idx) => [role, idx as ProvCode]),
);

type EncodeCommonInput = {
  hydratedActors: ReadonlyMap<string, ActorSeed>;
  resolvedHandles: ReadonlyMap<string, string | null>;
  resolvedTitles: ReadonlyMap<string, { title: string; href: string; imageUrl: string | null }>;
  platformTruncated: boolean;
  communityTruncated: boolean;
  counterpartyTruncated: boolean;
  partialError: boolean;
};

export function effectiveRecipientOf(receipt: Receipt): string | null {
  if (receipt.to.kind === "account" && isDid(receipt.to.did)) return receipt.to.did;
  if (receipt.forUri && isAtUri(receipt.forUri)) {
    const owner = didOf(receipt.forUri);
    return isDid(owner) ? owner : null;
  }
  return null;
}

/** Single-pass URI deduplication + safe `toReceipt` parsing with recorder seeding. */
export function parseUniqueReceiptViews(rawViews: readonly RawReceiptView[]): {
  receipts: Receipt[];
  recorderSeeds: Map<string, ActorSeed>;
} {
  const seenUris = new Set<string>();
  const recorderSeeds = new Map<string, ActorSeed>();
  const receipts: Receipt[] = [];

  for (const view of rawViews) {
    const authorDid = view.author?.did;
    if (!authorDid || !isDid(authorDid) || !view.uri || seenUris.has(view.uri)) continue;
    seenUris.add(view.uri);
    let receipt: Receipt;
    try {
      receipt = toReceipt(view);
    } catch (err) {
      logError("[network-funding] skipping malformed receipt", err, { uri: view.uri });
      continue;
    }
    if (!isDid(receipt.recorderDid)) continue;
    if (!recorderSeeds.has(authorDid)) {
      const card = toActorCard(view.author);
      recorderSeeds.set(authorDid, {
        did: card.did,
        handle: card.handle,
        displayName: trimBounded(card.displayName, MAX_STRING_CHARS) ?? card.did,
        avatarUrl: card.avatarUrl,
        isOrganization: Boolean(card.isOrganization),
      });
    }
    receipts.push(receipt);
  }
  return { receipts, recorderSeeds };
}

export function classifyNetworkReceipts(receipts: readonly Receipt[]): ClassifiedReceipt[] {
  const byRecipient = new Map<string, Receipt[]>();
  const direct: ClassifiedReceipt[] = [];

  for (const r of receipts) {
    if (!isCountableFundingReceipt(r)) continue;
    const recipient = effectiveRecipientOf(r);
    if (!recipient) {
      const fromDid = r.from.kind === "account" ? r.from.did : null;
      const provenance: FundingProvenance = isTrustedFundingPlatform(r.recorderDid)
        ? "platform"
        : fromDid && r.recorderDid === fromDid
          ? "sender"
          : "other";
      direct.push({ receipt: r, provenance });
      continue;
    }
    const list = byRecipient.get(recipient);
    if (list) list.push(r);
    else byRecipient.set(recipient, [r]);
  }

  const out: ClassifiedReceipt[] = [...direct];
  for (const [recipientDid, group] of byRecipient) {
    out.push(...classifyFundingReceipts(group, recipientDid));
  }
  return out;
}

/**
 * Selects hydration targets prioritizing verified (platform + both) receipts
 * ranked by receipt count so unverified or high-unit spam cannot starve hydration.
 */
export function selectHydrationTargets(
  classified: readonly ClassifiedReceipt[],
  maxActors: number,
): { didsToHydrate: string[]; projectUris: string[] } {
  const verifiedRecip = new Map<string, number>();
  const verifiedDonor = new Map<string, number>();
  const verifiedProj = new Map<string, number>();
  const unverifiedRecip = new Map<string, number>();
  const unverifiedDonor = new Map<string, number>();
  const unverifiedProj = new Map<string, number>();

  for (const { receipt: r, provenance } of classified) {
    if (r.value === null || !isValidCurrencyCode(r.currency)) continue;
    const verified = isVerifiedProvenance(provenance);
    const rMap = verified ? verifiedRecip : unverifiedRecip;
    const dMap = verified ? verifiedDonor : unverifiedDonor;
    const pMap = verified ? verifiedProj : unverifiedProj;
    if (r.to.kind === "account" && isDid(r.to.did)) {
      rMap.set(r.to.did, (rMap.get(r.to.did) ?? 0) + 1);
    }
    if (r.from.kind === "account" && isDid(r.from.did)) {
      dMap.set(r.from.did, (dMap.get(r.from.did) ?? 0) + 1);
    }
    if (r.forUri && isAtUri(r.forUri)) {
      pMap.set(r.forUri, (pMap.get(r.forUri) ?? 0) + 1);
    }
  }

  const dids: string[] = [];
  const added = new Set<string>();
  const push = (did: string) => {
    if (dids.length >= maxActors || added.has(did)) return;
    added.add(did);
    dids.push(did);
  };
  for (const did of TRUSTED_FUNDING_PLATFORMS) push(did);
  for (const [did] of [...verifiedRecip.entries()].sort((a, b) => b[1] - a[1])) push(did);
  for (const [did] of [...verifiedDonor.entries()].sort((a, b) => b[1] - a[1])) push(did);
  for (const [did] of [...unverifiedRecip.entries()].sort((a, b) => b[1] - a[1])) push(did);
  for (const [did] of [...unverifiedDonor.entries()].sort((a, b) => b[1] - a[1])) push(did);

  const projAdded = new Set<string>();
  const projectUris: string[] = [];
  for (const map of [verifiedProj, unverifiedProj]) {
    for (const [uri] of [...map.entries()].sort((a, b) => b[1] - a[1])) {
      if (projAdded.has(uri)) continue;
      projAdded.add(uri);
      projectUris.push(uri);
    }
  }
  return { didsToHydrate: dids, projectUris };
}

/** Encodes classified receipts into a compact, verified-first-currency < 2 MB dataset. */
export function encodeNetworkFundingDataset(
  input: EncodeCommonInput & {
    classified: readonly ClassifiedReceipt[];
    recorderSeeds: ReadonlyMap<string, ActorSeed>;
  },
): NetworkFundingDataset {
  let unlistedTokenCount = 0;
  let inKindCount = 0;
  const priced: ClassifiedReceipt[] = [];

  for (const item of input.classified) {
    const r = item.receipt;
    const verified = isVerifiedProvenance(item.provenance);
    if (r.value === null && r.currency === null) {
      if (verified) inKindCount += 1;
      continue;
    }
    if (isOtherCurrencyReceipt(r)) {
      if (verified) unlistedTokenCount += 1;
      continue;
    }
    if (r.value === null || !isValidCurrencyCode(r.currency)) continue;
    priced.push(item);
  }

  // Keep verified receipts ahead of the global cap so unverified spam can never displace them.
  priced.sort((a, b) => {
    const av = isVerifiedProvenance(a.provenance) ? 1 : 0;
    const bv = isVerifiedProvenance(b.provenance) ? 1 : 0;
    if (av !== bv) return bv - av;
    return b.receipt.time - a.receipt.time;
  });

  const capHit = priced.length > MAX_TOTAL_RECEIPTS;
  const kept = capHit ? priced.slice(0, MAX_TOTAL_RECEIPTS) : priced;
  kept.sort((a, b) => b.receipt.time - a.receipt.time);

  // Order currencies by verified receipt count descending, then overall count descending,
  // so an unverified future-dated receipt can never hijack the default landing currency.
  const currencyStats = new Map<string, { verified: number; total: number }>();
  for (const { receipt: r, provenance } of kept) {
    if (!r.currency) continue;
    const code = r.currency.trim().toUpperCase();
    const stat = currencyStats.get(code) ?? { verified: 0, total: 0 };
    stat.total += 1;
    if (isVerifiedProvenance(provenance)) stat.verified += 1;
    currencyStats.set(code, stat);
  }
  const currencies = [...currencyStats.entries()]
    .sort((a, b) => b[1].verified - a[1].verified || b[1].total - a[1].total)
    .map(([code]) => code);
  const currencyIndex = new Map<string, number>(currencies.map((code, idx) => [code, idx]));

  const actorIndex = new Map<string, number>();
  const actors: CompactActorTuple[] = [];
  const internActor = (did: string): number => {
    const existing = actorIndex.get(did);
    if (existing !== undefined) return existing;
    const idx = actors.length;
    actorIndex.set(did, idx);
    const hydrated = input.hydratedActors.get(did) ?? input.recorderSeeds.get(did);
    const handle = input.resolvedHandles.get(did) ?? hydrated?.handle ?? null;
    if (!hydrated && !handle) {
      actors.push([did]);
    } else {
      actors.push([
        did,
        handle,
        trimBounded(hydrated?.displayName, MAX_STRING_CHARS) ?? did,
        hydrated?.avatarUrl ?? null,
        hydrated?.isOrganization ? 1 : 0,
      ]);
    }
    return idx;
  };

  const partyTextIndex = new Map<string, number>();
  const partyTexts: string[] = [];
  const internText = (value: string): number => {
    const safe = trimBounded(value, MAX_STRING_CHARS) ?? "";
    const existing = partyTextIndex.get(safe);
    if (existing !== undefined) return existing;
    const idx = partyTexts.length;
    partyTextIndex.set(safe, idx);
    partyTexts.push(safe);
    return idx;
  };

  const projectIndex = new Map<string, number>();
  const projects: CompactProjectTuple[] = [];
  const internProject = (uri: string): number => {
    const existing = projectIndex.get(uri);
    if (existing !== undefined) return existing;
    const idx = projects.length;
    projectIndex.set(uri, idx);
    const meta = input.resolvedTitles.get(uri);
    const href = meta?.href ?? subjectHref(uri) ?? "#";
    projects.push([
      uri,
      trimBounded(meta?.title, MAX_STRING_CHARS) ?? "Untitled project",
      href,
      meta?.imageUrl ?? null,
    ]);
    return idx;
  };

  const seenPlatformDids = new Set<string>();
  const receipts: CompactReceiptTuple[] = [];

  for (const { receipt: r, provenance } of kept) {
    if (r.value === null || !r.currency) continue;
    const curIdx = currencyIndex.get(r.currency.trim().toUpperCase());
    if (curIdx === undefined) continue;
    const recorderIdx = internActor(r.recorderDid);
    if (provenance === "platform") seenPlatformDids.add(r.recorderDid);

    const fromKind: PartyKindCode = r.from.kind === "account" ? 1 : r.from.kind === "text" ? 2 : 0;
    const fromRef =
      r.from.kind === "account"
        ? internActor(r.from.did)
        : r.from.kind === "text"
          ? internText(r.from.value)
          : -1;

    const toKind: PartyKindCode = r.to.kind === "account" ? 1 : r.to.kind === "text" ? 2 : 0;
    const toRef =
      r.to.kind === "account"
        ? internActor(r.to.did)
        : r.to.kind === "text"
          ? internText(r.to.value)
          : -1;

    const projIdx = r.forUri && isAtUri(r.forUri) ? internProject(r.forUri) : -1;
    const provCode = PROV_CODE_BY_ROLE.get(provenance) ?? 4;
    const rawSec = r.time > 0 ? Math.floor(r.time / 1000) : 0;
    const unixSec = rawSec > 0 && rawSec < MAX_SANE_UNIX_SEC ? rawSec : 0;

    receipts.push([
      rkeyOf(r.uri),
      recorderIdx,
      provCode,
      fromKind,
      fromRef,
      toKind,
      toRef,
      projIdx,
      r.value,
      curIdx,
      unixSec,
    ]);
  }

  const platforms: FundingPlatformInfo[] = TRUSTED_FUNDING_PLATFORMS.filter((did) =>
    seenPlatformDids.has(did),
  ).map((did) => {
    const actorIdx = internActor(did);
    const hydrated = input.hydratedActors.get(did) ?? input.recorderSeeds.get(did);
    const label = trustedFundingPlatformName(did) ?? hydrated?.displayName ?? did;
    return { actorIdx, label };
  });

  return {
    actors,
    projects,
    partyTexts,
    currencies,
    platforms,
    receipts,
    unlistedTokenCount,
    inKindCount,
    platformTruncated: input.platformTruncated || capHit,
    communityTruncated: input.communityTruncated || capHit,
    counterpartyTruncated: input.counterpartyTruncated,
    partialError: input.partialError,
  };
}

/** Convenience wrapper used by unit tests. */
export function buildNetworkFundingDataset(
  input: Omit<EncodeCommonInput, "counterpartyTruncated"> & {
    rawViews: readonly RawReceiptView[];
    counterpartyTruncated?: boolean;
  },
): NetworkFundingDataset {
  const { receipts, recorderSeeds } = parseUniqueReceiptViews(input.rawViews);
  const classified = classifyNetworkReceipts(receipts);
  return encodeNetworkFundingDataset({
    ...input,
    classified,
    recorderSeeds,
    counterpartyTruncated: input.counterpartyTruncated ?? false,
  });
}
