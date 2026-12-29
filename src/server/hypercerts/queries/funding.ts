// Funding receipt ledger and summary read queries.
import "server-only";

import { l } from "@atproto/lex";
import { org } from "@hypercerts-org/api";
import { cacheLife, cacheTag } from "next/cache";
import { callView } from "@/server/external/views-service";
import { readPages } from "@/server/hypercerts/read-pages";
import { createFallbackHandler } from "@/server/telemetry/soft-fail";
import { tags } from "../cache";
import {
  type ActorCard,
  classifyFundingReceipts,
  type FundingProvenance,
  formatMoney,
  getDidFromUri,
  getTrustedFundingAuthors,
  getTrustedPlatformName,
  isTrustedFundingPlatform,
  isTrustedFundingReceipt,
  isValidCurrencyCode,
  type Page,
  type Receipt,
  TRUSTED_FUNDING_PLATFORMS,
  toActorCard,
  toReceipt,
} from "../views";
import { getActorCardsByDid } from "./actors";
import { type AtUri, api, type Did, getRequestOptions, withHandles } from "./client";
import { getRecordTitles } from "./record-titles";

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
    const { items, more, outOfTime } = await readPages(
      async (cursor) => {
        const page = await api.call(
          org.hypercerts.funding.listReceipts,
          { ...params, limit: 100, cursor },
          getRequestOptions(),
        );
        return { items: page.receipts.map(toReceipt), cursor: page.cursor };
      },
      {
        pages: MAX_CONFIRMATION_PAGES,
        budgetMs: CONFIRMATION_BUDGET_MS,
        onLimit: "return-truncated",
      },
    );
    return { receipts: items.filter(filter), capped: more, unavailable: outOfTime };
  } catch (err) {
    return createFallbackHandler(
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

function toReceiptParams(filter: ReceiptFilter) {
  if ("to" in filter) return { to: [filter.to], authors: getTrustedFundingAuthors(filter.to) };
  if ("from" in filter)
    return { from: [filter.from], authors: getTrustedFundingAuthors(filter.from) };
  if ("by" in filter) return { authors: [filter.by as Did] };
  return {
    forUris: [filter.for as AtUri],
    authors: getTrustedFundingAuthors(getDidFromUri(filter.for)),
  };
}

function isTrustedForFilter(receipt: Receipt, filter: ReceiptFilter): boolean {
  if ("by" in filter) return receipt.recorderDid === filter.by;
  const partyDid =
    "to" in filter ? filter.to : "from" in filter ? filter.from : getDidFromUri(filter.for);
  return isTrustedFundingReceipt(receipt, partyDid);
}

/** A page of receipts, newest first, with their accounts and subjects. */
export async function getReceipts(
  filter: ReceiptFilter,
  cursor?: string,
): Promise<Page<ReceiptRow> & { confirmationCapped: boolean; confirmationsUnavailable: boolean }> {
  "use cache";
  cacheTag(tags.funding(Object.values(filter)[0]));

  const page = await api.call(
    org.hypercerts.funding.listReceipts,
    { ...toReceiptParams(filter), limit: 50, cursor },
    getRequestOptions(),
  );
  const receipts = page.receipts
    .map((view) => ({
      receipt: toReceipt(view),
      recorder: toActorCard(view.author),
    }))
    .filter(({ receipt }) => isTrustedForFilter(receipt, filter));

  const recipientDid =
    "to" in filter ? filter.to : "for" in filter ? getDidFromUri(filter.for) : null;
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
    for (const page of [receipt.from, receipt.to]) if (page.kind === "account") dids.add(page.did);
    if (receipt.forUri) forUris.push(receipt.forUri);
  }
  const [subjects, actors, recorders] = await Promise.all([
    getRecordTitles(forUris),
    getActorCardsByDid([...dids]),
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
        platformName: getTrustedPlatformName(receipt.recorderDid),
        forTitle: subject?.title ?? null,
        forHref: subject?.href ?? null,
      };
    }),
    cursor: page.cursor ?? null,
    confirmationCapped: confirmationResult.capped,
    confirmationsUnavailable: confirmationResult.unavailable,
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
  /** Includes ledger entries without a displayable amount. */
  hasReceipts: boolean;
};

const count = l.integer({ minimum: 0 });
const totals = l.array(
  l.object({
    currency: l.refine(l.string(), {
      check: (s) => /^[A-Z][A-Z0-9.$_-]{1,11}$/.test(s),
      message: "Invalid funding currency",
    }),
    amount: l.refine(l.string(), {
      check: (s) => /^\d+(\.\d+)?$/.test(s) && /[1-9]/.test(s),
      message: "Invalid funding amount",
    }),
    gifts: l.integer({ minimum: 1 }),
  }),
);
const fundingSummary = l.object({
  hasReceipts: l.boolean(),
  totals,
  gifts: count,
  namedDonors: count,
  anonymousGifts: count,
  recipientOnlyTotals: totals,
  recipientOnlyGifts: count,
  senderRecordedTotals: totals,
  senderRecordedGifts: count,
  platforms: l.array(l.string({ format: "did" }), { maxLength: 64 }),
  bothSides: l.boolean(),
});

function formatTotals(entries: l.InferOutput<typeof totals>) {
  return entries
    .filter(({ currency }) => isValidCurrencyCode(currency))
    .map(({ currency, amount }) => ({ currency, amount: formatMoney(amount, currency) }));
}

/** Views matches counterparties and sums exact decimals. Certified owns currency and platform labels. */
export async function getFundingSummary(filter: ReceiptFilter): Promise<FundingSummary> {
  "use cache";
  cacheLife("public");
  const target = Object.values(filter)[0];
  cacheTag(tags.funding(target));
  const summary = fundingSummary.parse(
    await callView("getFundingSummary", {
      filter,
      trustedRecorders: TRUSTED_FUNDING_PLATFORMS,
    }),
  );
  const recordedBy = summary.platforms.flatMap((did) => getTrustedPlatformName(did) ?? []);
  if (summary.bothSides) recordedBy.push("both sides");
  return {
    totals: formatTotals(summary.totals),
    gifts: summary.gifts,
    otherCurrencyGifts: summary.totals.reduce(
      (n, entry) => (isValidCurrencyCode(entry.currency) ? n : n + entry.gifts),
      0,
    ),
    namedDonors: summary.namedDonors,
    anonymousGifts: summary.anonymousGifts,
    recipientOnlyTotals: formatTotals(summary.recipientOnlyTotals),
    recipientOnlyGifts: summary.recipientOnlyGifts,
    senderRecordedTotals: formatTotals(summary.senderRecordedTotals),
    senderRecordedGifts: summary.senderRecordedGifts,
    recordedBy,
    hasReceipts: summary.hasReceipts,
  };
}

/** Reuse the summary for funding tab metadata even for unpriced receipts. */
export async function hasFunding(filter: { to: string } | { from: string }): Promise<boolean> {
  return (await getFundingSummary(filter)).hasReceipts;
}
