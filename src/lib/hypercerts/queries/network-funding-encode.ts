// Pure classification and compact encoding for /funding snapshots.
// Separated from network-funding.ts so fetch orchestration and pure encoding stay small and testable.
import "server-only";

import { didOf, rkeyOf } from "@/lib/at-uri";
import { logError } from "@/lib/log";
import {
  type CompactActorTuple,
  type CompactProjectTuple,
  type CompactReceiptTuple,
  type FundingConfirmRole,
  type FundingPlatformInfo,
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
export type ActorSeed = {
  did: string;
  handle: string | null;
  displayName: string;
  avatarUrl: string | null;
  isOrganization: boolean;
};

const PROV_CODE_BY_ROLE = new Map<FundingConfirmRole, ProvCode>(
  PROV_CODES.map((role, idx) => [role, idx as ProvCode]),
);

export function effectiveRecipientOf(receipt: Receipt): string | null {
  if (receipt.to.kind === "account" && isDid(receipt.to.did)) return receipt.to.did;
  if (receipt.forUri && isAtUri(receipt.forUri)) {
    const owner = didOf(receipt.forUri);
    return isDid(owner) ? owner : null;
  }
  return null;
}

function classifyNetworkReceipts(receipts: readonly Receipt[]): ClassifiedReceipt[] {
  const byRecipient = new Map<string, Receipt[]>();
  const direct: ClassifiedReceipt[] = [];

  for (const r of receipts) {
    const recipient = effectiveRecipientOf(r);
    if (!recipient) {
      const fromDid = r.from.kind === "account" ? r.from.did : null;
      const provenance = isTrustedFundingPlatform(r.recorderDid)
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

/** Deduplicates, validates, classifies provenance, and encodes into a compact < 2 MB dataset. */
export function buildNetworkFundingDataset(input: {
  rawViews: readonly RawReceiptView[];
  hydratedActors: ReadonlyMap<string, ActorSeed>;
  resolvedHandles: ReadonlyMap<string, string | null>;
  resolvedTitles: ReadonlyMap<string, { title: string; href: string; imageUrl: string | null }>;
  platformTruncated: boolean;
  communityTruncated: boolean;
  partialError: boolean;
}): NetworkFundingDataset {
  const seenUris = new Set<string>();
  const recorderSeeds = new Map<string, ActorSeed>();
  const countableReceipts: Receipt[] = [];
  let unlistedTokenCount = 0;
  let inKindCount = 0;

  for (const view of input.rawViews) {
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
        displayName: card.displayName,
        avatarUrl: card.avatarUrl,
        isOrganization: Boolean(card.isOrganization),
      });
    }
    if (!isCountableFundingReceipt(receipt)) continue;
    if (receipt.value === null && receipt.currency === null) {
      inKindCount += 1;
      continue;
    }
    if (isOtherCurrencyReceipt(receipt)) {
      unlistedTokenCount += 1;
      continue;
    }
    if (receipt.value === null || !isValidCurrencyCode(receipt.currency)) continue;
    countableReceipts.push(receipt);
  }

  const classified = classifyNetworkReceipts(countableReceipts).sort(
    (a, b) => b.receipt.time - a.receipt.time,
  );

  const actorIndex = new Map<string, number>();
  const actors: CompactActorTuple[] = [];
  const internActor = (did: string): number => {
    const existing = actorIndex.get(did);
    if (existing !== undefined) return existing;
    const idx = actors.length;
    actorIndex.set(did, idx);
    const hydrated = input.hydratedActors.get(did) ?? recorderSeeds.get(did);
    const handle = input.resolvedHandles.get(did) ?? hydrated?.handle ?? null;
    if (!hydrated && !handle) {
      actors.push([did]);
    } else {
      actors.push([
        did,
        handle,
        hydrated?.displayName ?? did,
        hydrated?.avatarUrl ?? null,
        hydrated?.isOrganization ? 1 : 0,
      ]);
    }
    return idx;
  };

  const partyTextIndex = new Map<string, number>();
  const partyTexts: string[] = [];
  const internText = (value: string): number => {
    const existing = partyTextIndex.get(value);
    if (existing !== undefined) return existing;
    const idx = partyTexts.length;
    partyTextIndex.set(value, idx);
    partyTexts.push(value);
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
    projects.push([uri, meta?.title ?? "Untitled project", href, meta?.imageUrl ?? null]);
    return idx;
  };

  const currencyIndex = new Map<string, number>();
  const currencies: string[] = [];
  const internCurrency = (raw: string): number => {
    const code = raw.trim().toUpperCase();
    const existing = currencyIndex.get(code);
    if (existing !== undefined) return existing;
    const idx = currencies.length;
    currencyIndex.set(code, idx);
    currencies.push(code);
    return idx;
  };

  const seenPlatformDids = new Set<string>();
  const receipts: CompactReceiptTuple[] = [];

  for (const { receipt: r, provenance } of classified) {
    if (r.value === null || !r.currency) continue;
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
    const curIdx = internCurrency(r.currency);
    const provCode = PROV_CODE_BY_ROLE.get(provenance) ?? 4;
    const unixSec = r.time > 0 ? Math.floor(r.time / 1000) : 0;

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
    const hydrated = input.hydratedActors.get(did) ?? recorderSeeds.get(did);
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
    platformTruncated: input.platformTruncated,
    communityTruncated: input.communityTruncated,
    partialError: input.partialError,
  };
}
