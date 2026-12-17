// Funding receipt ledger and summary read queries.
import "server-only";

import { org } from "@hypercerts-org/api";
import { cacheLife, cacheTag } from "next/cache";
import { readPages } from "@/lib/read-pages";
import { tags } from "../cache";
import {
  type ActorCard,
  didOf,
  isCountableFundingReceipt,
  isTrustedFundingReceipt,
  type Page,
  type Receipt,
  toActorCard,
  toReceipt,
  totalsByCurrency,
  trustedFundingAuthors,
} from "../views";
import { actorCards } from "./actors";
import { type AtUri, api, type Did, publicData, read, withHandles } from "./client";
import { resolveRecordTitles } from "./work";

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
  /** What it is for, when that is a project or an activity. */
  forTitle: string | null;
  forHref: string | null;
};

/**
 * Pages of receipts a summary reads: 20,000 receipts, enough for every
 * account today (Ma Earth confirmed about 15,000). The API gives no totals.
 */
const FUNDING_PAGES = 200;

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
export async function listReceiptsPage(
  filter: ReceiptFilter,
  cursor?: string,
): Promise<Page<ReceiptRow>> {
  "use cache";
  publicData(tags.funding(Object.values(filter)[0]));

  const out = await api.call(
    org.hypercerts.funding.listReceipts,
    { ...receiptParams(filter), limit: 50, cursor },
    read(),
  );
  const receipts = out.receipts
    .map((view) => ({
      receipt: toReceipt(view),
      recorder: toActorCard(view.author),
    }))
    .filter(({ receipt }) => isTrustedForFilter(receipt, filter));

  // Every account named, and every project or activity funded: batched.
  const dids = new Set<string>();
  const forUris: string[] = [];
  for (const { receipt } of receipts) {
    for (const p of [receipt.from, receipt.to]) if (p.kind === "account") dids.add(p.did);
    if (receipt.forUri) forUris.push(receipt.forUri);
  }
  const [subjects, actors, recorders] = await Promise.all([
    resolveRecordTitles(forUris),
    actorCards([...dids]),
    withHandles(receipts.map((r) => r.recorder)),
  ]);

  return {
    items: receipts.map(({ receipt }, i) => {
      const subject = receipt.forUri ? subjects.get(receipt.forUri) : undefined;
      return {
        ...receipt,
        fromActor: receipt.from.kind === "account" ? (actors.get(receipt.from.did) ?? null) : null,
        toActor: receipt.to.kind === "account" ? (actors.get(receipt.to.did) ?? null) : null,
        recorder: recorders[i],
        forTitle: subject?.title ?? null,
        forHref: subject?.href ?? null,
      };
    }),
    cursor: out.cursor ?? null,
  };
}

export type FundingSummary = {
  /** Totals by currency, largest first. */
  totals: { currency: string; amount: string }[];
  gifts: number;
  /** Distinct senders named (an account or a wallet). */
  namedDonors: number;
  anonymousGifts: number;
  /** Whether it stopped at FUNDING_PAGES with more to read. */
  capped: boolean;
};

/**
 * What the receipts add up to: totals, gifts, donors. Kept for hours, not the
 * minute public data is: a large account takes many calls to add up.
 */
export async function getFundingSummary(filter: ReceiptFilter): Promise<FundingSummary> {
  "use cache";
  cacheLife("hours");
  cacheTag(tags.funding(Object.values(filter)[0]));

  const { items: rawReceipts, more: capped } = await readPages(
    async (cursor) => {
      const out = await api.call(
        org.hypercerts.funding.listReceipts,
        { ...receiptParams(filter), limit: 100, cursor },
        read(),
      );
      return { items: out.receipts.map(toReceipt), cursor: out.cursor };
    },
    { pages: FUNDING_PAGES },
  );
  const receipts = rawReceipts.filter(
    (receipt) => isTrustedForFilter(receipt, filter) && isCountableFundingReceipt(receipt),
  );
  const donors = new Set(
    receipts.flatMap((r) =>
      r.from.kind === "account" ? [r.from.did] : r.from.kind === "text" ? [r.from.value] : [],
    ),
  );
  return {
    totals: totalsByCurrency(receipts),
    gifts: receipts.length,
    namedDonors: donors.size,
    anonymousGifts: receipts.filter((r) => r.from.kind === "anonymous").length,
    capped,
  };
}

/** Whether record `uri` (a project or an activity) has any funding receipts. */
export async function hasRecordFunding(uri: string): Promise<boolean> {
  "use cache";
  publicData(tags.funding(uri));

  const { receipts } = await api.call(
    org.hypercerts.funding.listReceipts,
    { ...receiptParams({ for: uri }), limit: 1 },
    read(),
  );
  return receipts.length > 0;
}

/**
 * Whether an account received (`to`) or gave (`from`) any funding receipts
 * (1 call, for the profile rail and the Funding and Projects tabs).
 */
export async function hasFunding(filter: { to: string } | { from: string }): Promise<boolean> {
  "use cache";
  publicData(tags.funding("to" in filter ? filter.to : filter.from));

  const { receipts } = await api.call(
    org.hypercerts.funding.listReceipts,
    { ...receiptParams(filter), limit: 1 },
    read(),
  );
  return receipts.length > 0;
}
