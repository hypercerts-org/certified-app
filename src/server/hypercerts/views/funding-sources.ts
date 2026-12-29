// Who recorded a funding receipt, and whether it counts: the trusted funding
// platforms, and matching a sender's receipt with the recipient's.

import "server-only";

import { l } from "@atproto/lex";
import type { Did } from "@/lib/records/identifiers";
import { logError } from "@/server/telemetry/log";
import { isCountableFundingReceipt } from "./currencies";
import type { Receipt } from "./receipts";

/** Curated partner funding platform DIDs (Ma Earth is also used by "Also on"). */
export const MAEARTH_DID: l.DidString = "did:plc:7ffezlhobzihdt3nbazysgvr";

export const GAINFOREST_DID: l.DidString = "did:plc:edod7rboajioq3jbyxsgeicc";

export const BIOME_TRUST_DID: l.DidString = "did:plc:2pfslyh6q2lk46xqwshjd6sc";

/**
 * Curated partner funding platforms whose receipts Certified includes in
 * headline totals and feeds. Extra platform DIDs can be added via
 * `TRUSTED_FUNDING_RECORDERS` (capped well below `listReceipts`'s 100-author
 * API ceiling).
 */
const BUILTIN_FUNDING_PLATFORM_NAMES = new Map<l.DidString, string>([
  [MAEARTH_DID, "Ma Earth"],
  [GAINFOREST_DID, "GainForest"],
  [BIOME_TRUST_DID, "Biome Trust"],
]);

const MAX_TRUSTED_FUNDING_PLATFORMS = 50;

function readTrustedFundingPlatforms(): readonly l.DidString[] {
  const validExtra: l.DidString[] = [];
  const invalid: string[] = [];
  const raw = process.env.TRUSTED_FUNDING_RECORDERS ?? "";
  for (const part of raw.split(",")) {
    const entry = part.trim();
    if (!entry) continue;
    if (l.isDidString(entry)) validExtra.push(entry);
    else invalid.push(entry);
  }
  if (invalid.length > 0) {
    logError("[funding] ignoring invalid TRUSTED_FUNDING_RECORDERS entries", null, {
      invalidCount: invalid.length,
    });
  }
  return [...new Set([...BUILTIN_FUNDING_PLATFORM_NAMES.keys(), ...validExtra])].slice(
    0,
    MAX_TRUSTED_FUNDING_PLATFORMS,
  );
}

export const TRUSTED_FUNDING_PLATFORMS = readTrustedFundingPlatforms();

const TRUSTED_FUNDING_PLATFORM_SET = new Set<string>(TRUSTED_FUNDING_PLATFORMS);

/** Whether `did` is a curated partner funding platform. */
export function isTrustedFundingPlatform(did: Did | null | undefined): boolean {
  return typeof did === "string" && TRUSTED_FUNDING_PLATFORM_SET.has(did);
}

/** Display name for a built-in partner funding platform, if known. */
export function getTrustedPlatformName(did: Did | null | undefined): string | null {
  return typeof did === "string" && l.isDidString(did)
    ? (BUILTIN_FUNDING_PLATFORM_NAMES.get(did) ?? null)
    : null;
}

/**
 * Author DIDs trusted to attest funding for `partyDid` (the recipient/record
 * owner on received views, or the donor on given views): the party itself plus
 * curated partner platforms.
 */
export function getTrustedFundingAuthors(partyDid: Did): l.DidString[] {
  if (!l.isDidString(partyDid) || TRUSTED_FUNDING_PLATFORM_SET.has(partyDid)) {
    return [...TRUSTED_FUNDING_PLATFORMS];
  }
  return [partyDid, ...TRUSTED_FUNDING_PLATFORMS];
}

/** Whether `receipt` was recorded by `partyDid` or a trusted partner platform. */
export function isTrustedFundingReceipt(
  receipt: Pick<Receipt, "recorderDid">,
  partyDid: Did,
): boolean {
  return receipt.recorderDid === partyDid || TRUSTED_FUNDING_PLATFORM_SET.has(receipt.recorderDid);
}

/**
 * Who confirmed a funding receipt:
 * - `platform`: recorded by a curated partner platform (Ma Earth, GainForest, Biome Trust, or configured).
 * - `both`: matched between a sender-recorded and a recipient-recorded receipt.
 * - `sender`: recorded only by the sender.
 * - `recipient`: recorded only by the recipient/owner (self-reported).
 * - `other`: recorded by an unrelated third party.
 */
export type FundingProvenance = "platform" | "both" | "sender" | "recipient" | "other";

// Compare the significant digits and decimal exponent, as SQL numeric does.
// Only the exponent needs arithmetic. A malformed price is never an unpriced gift.
function getTransferAmount(receipt: Receipt): string | null {
  if (!isCountableFundingReceipt(receipt)) return null;
  if (receipt.rawAmount === undefined) return receipt.value === null ? "" : null;
  if (receipt.value === null) return null;
  const match = /^\+?(\d*)(?:\.(\d*))?(?:e([+-]?\d+))?$/i.exec(receipt.rawAmount.trim());
  if (!match) return null;
  const [, whole, fraction = "", exponent = "0"] = match;
  const digits = (whole + fraction).replace(/^0+/, "");
  const coefficient = digits.replace(/0+$/, "");
  return `${coefficient}e${Number(exponent) - fraction.length + digits.length - coefficient.length}`;
}

function getTransferKey(receipt: Receipt, recipientDid: Did): string | null {
  const fromDid = receipt.from.kind === "account" ? receipt.from.did : null;
  const toDid = receipt.to.kind === "account" ? receipt.to.did : null;
  if (!fromDid || fromDid === recipientDid || fromDid === toDid) return null;
  if (!toDid && !receipt.forUri) return null;
  const toKey = toDid ?? (receipt.to.kind === "text" ? receipt.to.value.trim().toLowerCase() : "");
  const amount = getTransferAmount(receipt);
  if (amount === null) return null;
  const currency = receipt.currency?.trim().toUpperCase() ?? "";
  return `${fromDid}|${toKey}|${currency}|${amount}|${receipt.forUri ?? ""}`;
}

export type ClassifiedReceipt = {
  receipt: Receipt;
  provenance: FundingProvenance;
};

/**
 * Classifies a set of receipts for `recipientDid` by provenance and pairs
 * matching sender + recipient receipts into a single deduplicated `"both"`
 * confirmation so both-sides receipts count once in headline totals while
 * recipient-only and sender-only receipts stay separated.
 */
export function classifyFundingReceipts(
  receipts: readonly Receipt[],
  recipientDid: Did,
): ClassifiedReceipt[] {
  // Deduplicate by URI as defense-in-depth so overlapping queries can never
  // double-count the same receipt.
  const seenUris = new Set<string>();
  const unique: Receipt[] = [];
  for (const receipt of receipts) {
    if (seenUris.has(receipt.uri)) continue;
    seenUris.add(receipt.uri);
    unique.push(receipt);
  }

  const senderKeys = new Map<string, number>();
  const recipientKeys = new Map<string, number>();

  for (const receipt of unique) {
    if (TRUSTED_FUNDING_PLATFORM_SET.has(receipt.recorderDid)) continue;
    const key = getTransferKey(receipt, recipientDid);
    if (!key) continue;
    const fromDid = receipt.from.kind === "account" ? receipt.from.did : null;
    if (receipt.recorderDid === recipientDid) {
      recipientKeys.set(key, (recipientKeys.get(key) ?? 0) + 1);
    } else if (fromDid && receipt.recorderDid === fromDid) {
      senderKeys.set(key, (senderKeys.get(key) ?? 0) + 1);
    }
  }

  const matchedPairs = new Map<string, number>();
  for (const [key, rCount] of recipientKeys) {
    const sCount = senderKeys.get(key) ?? 0;
    if (sCount > 0) matchedPairs.set(key, Math.min(rCount, sCount));
  }
  const remainingRecipientPairs = new Map(matchedPairs);
  const remainingSenderToSkip = new Map(matchedPairs);

  const classified: ClassifiedReceipt[] = [];
  for (const receipt of unique) {
    if (TRUSTED_FUNDING_PLATFORM_SET.has(receipt.recorderDid)) {
      classified.push({ receipt, provenance: "platform" });
      continue;
    }
    const key = getTransferKey(receipt, recipientDid);
    const fromDid = receipt.from.kind === "account" ? receipt.from.did : null;
    if (receipt.recorderDid === recipientDid) {
      const pairCount = key ? (remainingRecipientPairs.get(key) ?? 0) : 0;
      if (key && pairCount > 0) {
        remainingRecipientPairs.set(key, pairCount - 1);
        classified.push({ receipt, provenance: "both" });
      } else {
        classified.push({ receipt, provenance: "recipient" });
      }
      continue;
    }
    if (fromDid && receipt.recorderDid === fromDid) {
      const skipCount = key ? (remainingSenderToSkip.get(key) ?? 0) : 0;
      if (key && skipCount > 0) {
        remainingSenderToSkip.set(key, skipCount - 1);
        continue;
      }
      classified.push({ receipt, provenance: "sender" });
      continue;
    }
    classified.push({ receipt, provenance: "other" });
  }
  return classified;
}
