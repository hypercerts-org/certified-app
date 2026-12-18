// Single funding receipt detail read query and metadata extraction.
import "server-only";

import { org } from "@hypercerts-org/api";
import { cacheLife, cacheTag } from "next/cache";
import { softFail } from "@/lib/soft-fail";
import { isDid } from "@/lib/validate";
import { tags } from "../cache";
import {
  type ActorCard,
  classifyFundingReceipts,
  didOf,
  type FundingProvenance,
  formatMoney,
  isTrustedFundingPlatform,
  type Receipt,
  rkeyOf,
  toActorCard,
  toReceipt,
  trustedFundingPlatformName,
} from "../views";
import { actorCards } from "./actors";
import { type AtUri, api, type Did, missingData, read, readOrNull, withHandles } from "./client";
import { resolveRecordTitles } from "./work";

type ReceiptView = org.hypercerts.funding.getReceipt.ReceiptView;

export type ReceiptDetail = Receipt & {
  cid: string;
  rkey: string;
  /** Human-readable payment rail ("Onchain", "Card", "Bank transfer"), or null. */
  paymentRail: string | null;
  /** Net amount after fees/conversion when distinct from gross `amount`. */
  netAmount: string | null;
  /** Raw `paymentNetwork` string, for explorer links on wallet addresses. */
  rawNetwork: string | null;
  /** ISO datetime when the payment occurred, if recorded and valid. */
  occurredAtIso: string | null;
  /** ISO datetime when the receipt record was created, if valid. */
  createdAtIso: string | null;
  /** Formatted UTC timestamp when the record was created. */
  recordedStamp: string | null;
  /** Free-text intermediary name when `via` is plain text. */
  viaText: string | null;
  fromActor: ActorCard | null;
  toActor: ActorCard | null;
  viaActor: ActorCard | null;
  recorder: ActorCard;
  provenance: FundingProvenance;
  platformName: string | null;
  forTitle: string | null;
  forHref: string | null;
  /** Matching counterparty receipt AT-URI when confirmed by both sides. */
  counterpartyUri: string | null;
};

const PAYMENT_RAIL_LABELS = new Map<string, string>([
  ["onchain", "Onchain"],
  ["bank_transfer", "Bank transfer"],
  ["card", "Card"],
  ["direct_debit", "Direct debit"],
  ["mobile_money", "Mobile money"],
  ["payment_processor", "Payment processor"],
  ["cash", "Cash"],
  ["check", "Check"],
]);

const utcStampFormatter = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "UTC",
});

function formatPaymentRail(value: string | undefined): string | null {
  const clean = typeof value === "string" ? value.trim() : "";
  if (!clean) return null;
  const known = PAYMENT_RAIL_LABELS.get(clean.toLowerCase());
  if (known) return known;
  const words = clean.replace(/[_-]+/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function validIsoDate(value: string | undefined): string | null {
  if (typeof value !== "string" || !value) return null;
  return Number.isNaN(new Date(value).getTime()) ? null : value;
}

function formatUtcStamp(iso: string | null): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : `${utcStampFormatter.format(date)} UTC`;
}

function extractViaText(via: ReceiptView["record"]["via"]): string | null {
  if (!via || typeof via !== "object" || !("value" in via)) return null;
  return typeof via.value === "string" ? via.value.trim() || null : null;
}

function extractReceiptDetails(view: ReceiptView) {
  const base = toReceipt(view);
  const record = view.record;
  const grossRaw = typeof record.amount === "string" ? record.amount : null;
  const netRaw = typeof record.netAmount === "string" ? record.netAmount : null;
  const netCurrency =
    (typeof record.netCurrency === "string" ? record.netCurrency.trim() : "") || base.currency;
  const formattedNet =
    grossRaw !== null && netRaw !== null ? formatMoney(netRaw, netCurrency) : null;
  const occurredAtIso = validIsoDate(record.occurredAt);
  const createdAtIso = validIsoDate(record.createdAt);
  return {
    ...base,
    cid: view.cid,
    rkey: rkeyOf(view.uri),
    paymentRail: formatPaymentRail(record.paymentRail),
    netAmount: formattedNet && formattedNet !== base.amount ? formattedNet : null,
    rawNetwork:
      typeof record.paymentNetwork === "string" ? record.paymentNetwork.trim() || null : null,
    occurredAtIso,
    createdAtIso,
    recordedStamp: formatUtcStamp(createdAtIso),
    viaText: extractViaText(record.via),
  };
}

async function resolveReceiptProvenance(
  receipt: Receipt,
): Promise<{ provenance: FundingProvenance; counterpartyUri: string | null }> {
  if (isTrustedFundingPlatform(receipt.recorderDid)) {
    return { provenance: "platform", counterpartyUri: null };
  }

  const recipientDid =
    receipt.to.kind === "account"
      ? receipt.to.did
      : receipt.forUri && isDid(didOf(receipt.forUri))
        ? didOf(receipt.forUri)
        : null;
  const senderDid = receipt.from.kind === "account" ? receipt.from.did : null;

  const isRecipientRecorded = Boolean(recipientDid && receipt.recorderDid === recipientDid);
  const isSenderRecorded = Boolean(senderDid && receipt.recorderDid === senderDid);
  if (!isRecipientRecorded && !isSenderRecorded) {
    return { provenance: "other", counterpartyUri: null };
  }

  const fallback: FundingProvenance = isRecipientRecorded ? "recipient" : "sender";
  if (!recipientDid || !senderDid || senderDid === recipientDid) {
    return { provenance: fallback, counterpartyUri: null };
  }

  const counterpartyDid = isRecipientRecorded ? senderDid : recipientDid;
  if (isTrustedFundingPlatform(counterpartyDid)) {
    return { provenance: fallback, counterpartyUri: null };
  }

  const target =
    receipt.to.kind === "account"
      ? { to: [receipt.to.did] }
      : receipt.forUri
        ? { forUris: [receipt.forUri as AtUri] }
        : null;
  if (!target) {
    return { provenance: fallback, counterpartyUri: null };
  }

  try {
    const out = await api.call(
      org.hypercerts.funding.listReceipts,
      { ...target, authors: [counterpartyDid as Did], limit: 100 },
      read(),
    );
    const counterpartyReceipts = out.receipts
      .map(toReceipt)
      .filter((entry) => entry.recorderDid === counterpartyDid);
    if (counterpartyReceipts.length === 0) {
      return { provenance: fallback, counterpartyUri: null };
    }
    const classified = classifyFundingReceipts(
      isRecipientRecorded ? [receipt, ...counterpartyReceipts] : [...counterpartyReceipts, receipt],
      recipientDid,
    );
    if (isRecipientRecorded) {
      const own = classified.find((entry) => entry.receipt.uri === receipt.uri);
      if (own?.provenance === "both") {
        const remainingUris = new Set(classified.map((entry) => entry.receipt.uri));
        const matched = counterpartyReceipts.find((entry) => !remainingUris.has(entry.uri));
        return { provenance: "both", counterpartyUri: matched?.uri ?? null };
      }
      return { provenance: "recipient", counterpartyUri: null };
    }
    const matched = classified.find((entry) => entry.provenance === "both");
    if (matched) {
      return { provenance: "both", counterpartyUri: matched.receipt.uri };
    }
    return { provenance: "sender", counterpartyUri: null };
  } catch (err) {
    return softFail(
      { provenance: fallback, counterpartyUri: null },
      "[funding] receipt provenance confirmation failed",
    )(err);
  }
}

/**
 * One indexed funding receipt with hydrated parties, funded target, and
 * provenance, or null when no receipt exists at `uri`.
 */
export async function getReceipt(uri: string): Promise<ReceiptDetail | null> {
  "use cache";
  cacheTag(tags.receipt(uri));
  const recorderFromUri = didOf(uri);
  if (recorderFromUri) cacheTag(tags.funding(recorderFromUri));

  const body = await readOrNull(org.hypercerts.funding.getReceipt, {
    params: { uri: uri as AtUri },
  });
  if (!body) {
    missingData();
    return null;
  }
  cacheLife("public");

  const view = body.receipt;
  const details = extractReceiptDetails(view);
  if (details.from.kind === "account") cacheTag(tags.funding(details.from.did));
  if (details.to.kind === "account") cacheTag(tags.funding(details.to.did));
  if (details.forUri) cacheTag(tags.funding(details.forUri));

  const dids = new Set<string>();
  if (details.from.kind === "account") dids.add(details.from.did);
  if (details.to.kind === "account") dids.add(details.to.did);
  if (details.viaDid && details.viaDid !== details.recorderDid) dids.add(details.viaDid);

  const [subjects, actors, [recorder], confirmation] = await Promise.all([
    details.forUri ? resolveRecordTitles([details.forUri]) : Promise.resolve(new Map()),
    dids.size > 0 ? actorCards([...dids]) : Promise.resolve(new Map<string, ActorCard>()),
    withHandles([toActorCard(view.author)]),
    resolveReceiptProvenance(details),
  ]);

  const subject = details.forUri ? subjects.get(details.forUri) : undefined;
  return {
    ...details,
    fromActor: details.from.kind === "account" ? (actors.get(details.from.did) ?? null) : null,
    toActor: details.to.kind === "account" ? (actors.get(details.to.did) ?? null) : null,
    viaActor:
      details.viaDid && details.viaDid !== details.recorderDid
        ? (actors.get(details.viaDid) ?? null)
        : null,
    recorder,
    provenance: confirmation.provenance,
    platformName: trustedFundingPlatformName(details.recorderDid),
    forTitle: subject?.title ?? null,
    forHref: subject?.href ?? null,
    counterpartyUri: confirmation.counterpartyUri,
  };
}
