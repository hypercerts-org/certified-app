// Single funding receipt detail read query and provenance resolution.
import "server-only";

import { org } from "@hypercerts-org/api";
import { cacheLife, cacheTag } from "next/cache";
import type { AtUri, Did } from "@/lib/records/identifiers";
import { isDid } from "@/lib/records/validate";
import { tags } from "../cache";
import {
  type ActorCard,
  classifyFundingReceipts,
  type FundingProvenance,
  getDidFromUri,
  getTrustedPlatformName,
  isTrustedFundingPlatform,
  type Receipt,
  toActorCard,
  toReceiptDetail,
} from "../views";
import { getActorCardsByDid } from "./actors";
import { fetchOrNull, withHandles } from "./client";
import { fetchCounterpartyConfirmations } from "./funding";
import { getRecordTitles } from "./record-titles";

type ConfirmationStatus = "complete" | "capped" | "unavailable";

export type ReceiptDetail = ReturnType<typeof toReceiptDetail> & {
  fromActor: ActorCard | null;
  toActor: ActorCard | null;
  viaActor: ActorCard | null;
  recorder: ActorCard;
  provenance: FundingProvenance;
  confirmationStatus: ConfirmationStatus;
  platformName: string | null;
  forTitle: string | null;
  forHref: string | null;
  /** Matching counterparty receipt AT-URI when confirmed by both sides. */
  counterpartyUri: AtUri | null;
};

async function getReceiptProvenance(receipt: Receipt): Promise<{
  provenance: FundingProvenance;
  counterpartyUri: AtUri | null;
  confirmationStatus: ConfirmationStatus;
}> {
  if (isTrustedFundingPlatform(receipt.recorderDid)) {
    return { provenance: "platform", counterpartyUri: null, confirmationStatus: "complete" };
  }

  const recipientDid =
    receipt.to.kind === "account"
      ? receipt.to.did
      : receipt.forUri && isDid(getDidFromUri(receipt.forUri))
        ? getDidFromUri(receipt.forUri)
        : null;
  const senderDid = receipt.from.kind === "account" ? receipt.from.did : null;

  const isRecipientRecorded = Boolean(recipientDid && receipt.recorderDid === recipientDid);
  const isSenderRecorded = Boolean(senderDid && receipt.recorderDid === senderDid);
  if (!isRecipientRecorded && !isSenderRecorded) {
    return { provenance: "other", counterpartyUri: null, confirmationStatus: "complete" };
  }

  const fallback: FundingProvenance = isRecipientRecorded ? "recipient" : "sender";
  if (!recipientDid || !senderDid || senderDid === recipientDid) {
    return { provenance: fallback, counterpartyUri: null, confirmationStatus: "complete" };
  }

  const counterpartyDid = isRecipientRecorded ? senderDid : recipientDid;
  if (isTrustedFundingPlatform(counterpartyDid)) {
    return { provenance: fallback, counterpartyUri: null, confirmationStatus: "complete" };
  }

  const target =
    receipt.to.kind === "account"
      ? { to: [receipt.to.did] }
      : receipt.forUri
        ? { forUris: [receipt.forUri] }
        : null;
  if (!target) {
    return { provenance: fallback, counterpartyUri: null, confirmationStatus: "complete" };
  }

  const {
    receipts: counterpartyReceipts,
    capped,
    unavailable,
  } = await fetchCounterpartyConfirmations(
    { ...target, from: [senderDid], authors: [counterpartyDid] },
    (entry) => entry.recorderDid === counterpartyDid,
  );
  const unmatchedStatus: ConfirmationStatus = unavailable
    ? "unavailable"
    : capped
      ? "capped"
      : "complete";

  if (counterpartyReceipts.length === 0) {
    return { provenance: fallback, counterpartyUri: null, confirmationStatus: unmatchedStatus };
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
      return {
        provenance: "both",
        counterpartyUri: matched?.uri ?? null,
        confirmationStatus: "complete",
      };
    }
    return { provenance: "recipient", counterpartyUri: null, confirmationStatus: unmatchedStatus };
  }

  const matched = classified.find((entry) => entry.provenance === "both");
  if (matched) {
    return {
      provenance: "both",
      counterpartyUri: matched.receipt.uri,
      confirmationStatus: "complete",
    };
  }
  return { provenance: "sender", counterpartyUri: null, confirmationStatus: unmatchedStatus };
}

/**
 * One indexed funding receipt with its parties, funded target, and
 * provenance, or null when no receipt exists at `uri`.
 */
export async function getReceipt(uri: AtUri): Promise<ReceiptDetail | null> {
  "use cache";
  cacheTag(tags.receipt(uri));
  const recorderFromUri = getDidFromUri(uri);
  if (recorderFromUri) cacheTag(tags.funding(recorderFromUri));

  const body = await fetchOrNull(org.hypercerts.funding.getReceipt, {
    params: { uri: uri },
  });
  if (!body) {
    cacheLife("brief");
    return null;
  }

  const view = body.receipt;
  const details = toReceiptDetail(view);
  if (details.from.kind === "account") cacheTag(tags.funding(details.from.did));
  if (details.to.kind === "account") cacheTag(tags.funding(details.to.did));
  if (details.forUri) cacheTag(tags.funding(details.forUri));

  const dids = new Set<Did>();
  if (details.from.kind === "account") dids.add(details.from.did);
  if (details.to.kind === "account") dids.add(details.to.did);
  if (details.viaDid && details.viaDid !== details.recorderDid) dids.add(details.viaDid);

  const [subjects, actors, [recorder], confirmation] = await Promise.all([
    details.forUri ? getRecordTitles([details.forUri]) : Promise.resolve(new Map()),
    dids.size > 0 ? getActorCardsByDid([...dids]) : Promise.resolve(new Map<string, ActorCard>()),
    withHandles([toActorCard(view.author)]),
    getReceiptProvenance(details),
  ]);

  if (confirmation.confirmationStatus === "unavailable") cacheLife("brief");
  else cacheLife("public");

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
    confirmationStatus: confirmation.confirmationStatus,
    platformName: getTrustedPlatformName(details.recorderDid),
    forTitle: subject?.title ?? null,
    forHref: subject?.href ?? null,
    counterpartyUri: confirmation.counterpartyUri,
  };
}
