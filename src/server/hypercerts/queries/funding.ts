// Funding receipt ledger and summary read queries.
import "server-only";

import { org } from "@hypercerts-org/api";
import { cacheLife, cacheTag } from "next/cache";
import { readPages } from "@/server/hypercerts/read-pages";
import { softFail } from "@/server/telemetry/soft-fail";
import { tags } from "../cache";
import {
  type ActorCard,
  classifyFundingReceipts,
  didOf,
  type FundingProvenance,
  isCountableFundingReceipt,
  isOtherCurrencyReceipt,
  isTrustedFundingPlatform,
  isTrustedFundingReceipt,
  type Page,
  type Receipt,
  toActorCard,
  toReceipt,
  totalsByCurrency,
  trustedFundingAuthors,
  trustedFundingPlatformName,
} from "../views";
import { actorCards } from "./actors";
import { type AtUri, api, type Did, requestOptions, withHandles } from "./client";
import { getRecordTitles } from "./record-titles";

// with its accounts (sender, recipient, platform, recorder) and what it is
// for resolved. Summaries page through the receipts (the API gives no
// totals), up to FUNDING_PAGES pages.

/**
 * Receipts to or from an account, for a record, or confirmed by an account:
 * written by it, as the platform that processed the payments does (staging's
 * "Confirmed by"; the API filters by author, not by `via`).
 */
export type ReceiptFilter = { to: string } | { from: string } | { for: string } | { by: string };

export type ReceiptRow = Receipt & {
  fromActor: ActorCard | null;
  toActor: ActorCard | null;
  /** Who recorded it: the "Confirmed by" column. */
  recorder: ActorCard;
  /** Who confirmed the receipt (platform, both sides, sender, recipient-only). */
  provenance: FundingProvenance;
  /** Curated display name for built-in funding platforms ("Ma Earth", "GainForest"). */
  platformName: string | null;
  /** What it is for, when that is a project or an activity. */
  forTitle: string | null;
  forHref: string | null;
};

const MAX_CONFIRMATION_SENDERS = 50;
const MAX_CONFIRMATION_PAGES = 20;
const CONFIRMATION_BUDGET_MS = 12_000;

/** Pages through counterparty confirmation receipts matching `params`. */
export async function fetchCounterpartyConfirmations(
  params: { to?: string[]; forUris?: AtUri[]; from?: string[]; authors: Did[] },
  filter: (receipt: Receipt) => boolean,
): Promise<{ receipts: Receipt[]; capped: boolean; unavailable: boolean }> {
  try {
    const { items, more } = await readPages(
      async (cursor) => {
        const page = await api.call(
          org.hypercerts.funding.listReceipts,
          { ...params, limit: 100, cursor },
          requestOptions(),
        );
        return { items: page.receipts.map(toReceipt), cursor: page.cursor };
      },
      { pages: MAX_CONFIRMATION_PAGES, budgetMs: CONFIRMATION_BUDGET_MS },
    );
    return { receipts: items.filter(filter), capped: more, unavailable: false };
  } catch (err) {
    return softFail(
      { receipts: [], capped: true, unavailable: true },
      "[funding] sender confirmation lookup failed",
    )(err);
  }
}

async function fetchSenderConfirmations(
  filter: { to: string } | { for: string },
  recipientDid: string,
  recipientReceipts: readonly Receipt[],
): Promise<{ receipts: Receipt[]; capped: boolean; unavailable: boolean }> {
  const allSenderDids = [
    ...new Set(
      recipientReceipts.flatMap((receipt) =>
        receipt.recorderDid === recipientDid &&
        !isTrustedFundingPlatform(receipt.recorderDid) &&
        receipt.from.kind === "account" &&
        receipt.from.did !== recipientDid &&
        !isTrustedFundingPlatform(receipt.from.did)
          ? [receipt.from.did as Did]
          : [],
      ),
    ),
  ];
  if (allSenderDids.length === 0) return { receipts: [], capped: false, unavailable: false };

  const sendersCapped = allSenderDids.length > MAX_CONFIRMATION_SENDERS;
  const senderDids = allSenderDids.slice(0, MAX_CONFIRMATION_SENDERS);
  const senderDidSet = new Set<string>(senderDids);
  const target = "to" in filter ? { to: [filter.to] } : { forUris: [filter.for as AtUri] };

  const result = await fetchCounterpartyConfirmations(
    { ...target, authors: senderDids },
    (receipt) =>
      senderDidSet.has(receipt.recorderDid) &&
      !isTrustedFundingPlatform(receipt.recorderDid) &&
      receipt.recorderDid !== recipientDid,
  );
  return {
    receipts: result.receipts,
    capped: sendersCapped || result.capped,
    unavailable: result.unavailable,
  };
}

/**
 * Pages of receipts a summary reads: 20,000 receipts, enough for every
 * account today (Ma Earth confirmed about 15,000). The API gives no totals.
 */
const FUNDING_PAGES = 200;
const FUNDING_SUMMARY_BUDGET_MS = 25_000;

function receiptParams(filter: ReceiptFilter) {
  if ("to" in filter) return { to: [filter.to], authors: trustedFundingAuthors(filter.to) };
  if ("from" in filter) return { from: [filter.from], authors: trustedFundingAuthors(filter.from) };
  if ("by" in filter) return { authors: [filter.by as Did] };
  return { forUris: [filter.for as AtUri], authors: trustedFundingAuthors(didOf(filter.for)) };
}

function isTrustedForFilter(receipt: Receipt, filter: ReceiptFilter): boolean {
  if ("by" in filter) return receipt.recorderDid === filter.by;
  const partyDid = "to" in filter ? filter.to : "from" in filter ? filter.from : didOf(filter.for);
  return isTrustedFundingReceipt(receipt, partyDid);
}

/** A page of receipts, newest first, with their accounts and subjects. */
export async function getReceipts(
  filter: ReceiptFilter,
  cursor?: string,
): Promise<Page<ReceiptRow> & { confirmationCapped: boolean }> {
  "use cache";
  cacheTag(tags.funding(Object.values(filter)[0]));

  const page = await api.call(
    org.hypercerts.funding.listReceipts,
    { ...receiptParams(filter), limit: 50, cursor },
    requestOptions(),
  );
  const receipts = page.receipts
    .map((view) => ({
      receipt: toReceipt(view),
      recorder: toActorCard(view.author),
    }))
    .filter(({ receipt }) => isTrustedForFilter(receipt, filter));

  const recipientDid = "to" in filter ? filter.to : "for" in filter ? didOf(filter.for) : null;
  const confirmationResult =
    recipientDid && ("to" in filter || "for" in filter)
      ? await fetchSenderConfirmations(
          filter,
          recipientDid,
          receipts.map((entry) => entry.receipt),
        )
      : { receipts: [], capped: false, unavailable: false };
  // Never cache a degraded confirmation lookup for the full public window.
  if (confirmationResult.unavailable) cacheLife("brief");
  else cacheLife("public");
  const senderConfirmations = confirmationResult.receipts;
  const provenanceByUri = new Map<string, FundingProvenance>();
  if (recipientDid) {
    for (const entry of classifyFundingReceipts(
      [...receipts.map((item) => item.receipt), ...senderConfirmations],
      recipientDid,
    )) {
      provenanceByUri.set(entry.receipt.uri, entry.provenance);
    }
  }

  // Every account named, and every project or activity funded: batched.
  const dids = new Set<string>();
  const forUris: string[] = [];
  for (const { receipt } of receipts) {
    for (const p of [receipt.from, receipt.to]) if (p.kind === "account") dids.add(p.did);
    if (receipt.forUri) forUris.push(receipt.forUri);
  }
  const [subjects, actors, recorders] = await Promise.all([
    getRecordTitles(forUris),
    actorCards([...dids]),
    withHandles(receipts.map((r) => r.recorder)),
  ]);

  return {
    items: receipts.map(({ receipt }, i) => {
      const subject = receipt.forUri ? subjects.get(receipt.forUri) : undefined;
      const provenance: FundingProvenance = recipientDid
        ? (provenanceByUri.get(receipt.uri) ?? "other")
        : isTrustedFundingPlatform(receipt.recorderDid)
          ? "platform"
          : "from" in filter && receipt.recorderDid === filter.from
            ? "sender"
            : "other";
      return {
        ...receipt,
        fromActor: receipt.from.kind === "account" ? (actors.get(receipt.from.did) ?? null) : null,
        toActor: receipt.to.kind === "account" ? (actors.get(receipt.to.did) ?? null) : null,
        recorder: recorders[i],
        provenance,
        platformName: trustedFundingPlatformName(receipt.recorderDid),
        forTitle: subject?.title ?? null,
        forHref: subject?.href ?? null,
      };
    }),
    cursor: page.cursor ?? null,
    confirmationCapped: confirmationResult.capped,
  };
}

export type FundingSummary = {
  /**
   * Verified headline totals by currency, largest first (platform + both-sides
   * on received views; platform only on given views).
   */
  totals: { currency: string; amount: string }[];
  gifts: number;
  /** Verified gifts denominated in clean token tickers outside the known ISO/token list. */
  otherCurrencyGifts: number;
  /** Distinct senders named (an account or a wallet) across verified gifts. */
  namedDonors: number;
  anonymousGifts: number;
  /** Recipient-only (self-reported) totals, kept separate from headline received totals. */
  recipientOnlyTotals: { currency: string; amount: string }[];
  recipientOnlyGifts: number;
  /** Sender-recorded (self-reported) totals, kept separate from headline given totals. */
  senderRecordedTotals: { currency: string; amount: string }[];
  senderRecordedGifts: number;
  /** Known partner platform names represented in verified totals (e.g. ["Ma Earth", "GainForest"]). */
  recordedBy: string[];
  /** Whether receipt or sender-confirmation reads hit a page/sender ceiling or failed partially. */
  capped: boolean;
};

// upstream: api-funding-sums
/**
 * What the receipts add up to: totals, gifts, donors. Kept for hours, not the
 * minute public data is: a large account takes many calls to add up.
 */
export async function getFundingSummary(filter: ReceiptFilter): Promise<FundingSummary> {
  "use cache";
  cacheTag(tags.funding(Object.values(filter)[0]));

  const { items: rawReceipts, more: capped } = await readPages(
    async (cursor) => {
      const page = await api.call(
        org.hypercerts.funding.listReceipts,
        { ...receiptParams(filter), limit: 100, cursor },
        requestOptions(),
      );
      return { items: page.receipts.map(toReceipt), cursor: page.cursor };
    },
    { pages: FUNDING_PAGES, budgetMs: FUNDING_SUMMARY_BUDGET_MS },
  );
  const countable = rawReceipts.filter(
    (receipt) => isTrustedForFilter(receipt, filter) && isCountableFundingReceipt(receipt),
  );

  let verified: Receipt[];
  let recipientOnly: Receipt[] = [];
  let senderRecorded: Receipt[] = [];
  let confirmationCapped = false;
  let confirmationUnavailable = false;
  if ("to" in filter || "for" in filter) {
    const recipientDid = "to" in filter ? filter.to : didOf(filter.for);
    const confirmation = await fetchSenderConfirmations(filter, recipientDid, countable);
    confirmationCapped = confirmation.capped;
    confirmationUnavailable = confirmation.unavailable;
    const senderConfirmations = confirmation.receipts.filter((receipt) =>
      isCountableFundingReceipt(receipt),
    );
    const classified = classifyFundingReceipts(
      [...countable, ...senderConfirmations],
      recipientDid,
    );
    verified = classified
      .filter((entry) => entry.provenance === "platform" || entry.provenance === "both")
      .map((entry) => entry.receipt);
    recipientOnly = classified
      .filter((entry) => entry.provenance === "recipient")
      .map((entry) => entry.receipt);
  } else if ("from" in filter) {
    // What the sender recorded itself is self-reported: only receipts a
    // partner platform recorded count in the headline given total.
    verified = countable.filter((receipt) => isTrustedFundingPlatform(receipt.recorderDid));
    senderRecorded = countable.filter((receipt) => !isTrustedFundingPlatform(receipt.recorderDid));
  } else {
    verified = countable;
  }

  // Never cache a summary with a failed sender-confirmation lookup for hours.
  if (confirmationUnavailable) cacheLife("brief");
  else cacheLife("hours");

  const donors = new Set(
    verified.flatMap((r) =>
      r.from.kind === "account" ? [r.from.did] : r.from.kind === "text" ? [r.from.value] : [],
    ),
  );
  const recordedBy = [
    ...new Set(
      verified.flatMap((receipt) => {
        const name = trustedFundingPlatformName(receipt.recorderDid);
        return name ? [name] : [];
      }),
    ),
  ];
  const hasBothSides =
    ("to" in filter || "for" in filter) &&
    verified.some((receipt) => !isTrustedFundingPlatform(receipt.recorderDid));
  if (hasBothSides) recordedBy.push("both sides");
  return {
    totals: totalsByCurrency(verified),
    gifts: verified.length,
    otherCurrencyGifts: verified.filter(isOtherCurrencyReceipt).length,
    namedDonors: donors.size,
    anonymousGifts: verified.filter((r) => r.from.kind === "anonymous").length,
    recipientOnlyTotals: totalsByCurrency(recipientOnly),
    recipientOnlyGifts: recipientOnly.length,
    senderRecordedTotals: totalsByCurrency(senderRecorded),
    senderRecordedGifts: senderRecorded.length,
    recordedBy,
    capped: capped || confirmationCapped,
  };
}

/** Whether record `uri` (a project or an activity) has any funding receipts. */
export async function hasRecordFunding(uri: string): Promise<boolean> {
  "use cache";
  cacheLife("public");
  cacheTag(tags.funding(uri));

  const { receipts } = await api.call(
    org.hypercerts.funding.listReceipts,
    { ...receiptParams({ for: uri }), limit: 1 },
    requestOptions(),
  );
  return receipts.length > 0;
}

/**
 * Whether an account received (`to`) or gave (`from`) any funding receipts
 * (1 call, for the profile rail and the Funding and Projects tabs).
 */
export async function hasFunding(filter: { to: string } | { from: string }): Promise<boolean> {
  "use cache";
  cacheLife("public");
  cacheTag(tags.funding("to" in filter ? filter.to : filter.from));

  const { receipts } = await api.call(
    org.hypercerts.funding.listReceipts,
    { ...receiptParams(filter), limit: 1 },
    requestOptions(),
  );
  return receipts.length > 0;
}
