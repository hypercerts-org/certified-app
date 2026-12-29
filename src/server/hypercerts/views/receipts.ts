// Funding receipts.
//
// A payment from a sender to a recipient (org.hypercerts.funding.receipt),
// recorded by any party: mostly a platform that processed it (via). Sender and
// recipient are an account, a record, or free text (a wallet address); the
// sender may be absent (anonymous). `for` is what the funding relates to: a
// project, an activity or an organization.

import "server-only";

import { l } from "@atproto/lex";
import { app, com, org } from "@hypercerts-org/api";
import { getDidFromUri, getRkeyFromUri } from "@/lib/records/at-uri";
import type { AtUri, Did } from "@/lib/records/identifiers";
import { isEvmAddress } from "@/lib/records/validate";
import { formatMoney } from "./currencies";
import type { FeedTarget } from "./feed";
import { formatDate } from "./fields";

type ReceiptView = org.hypercerts.funding.getReceipt.ReceiptView;

/** A sender or recipient as a receipt names it. */
export type ReceiptParty =
  { kind: "account"; did: Did } | { kind: "text"; value: string } | { kind: "anonymous" };

export type Receipt = {
  uri: AtUri;
  /** Who wrote the receipt (often the platform). */
  recorderDid: Did;
  from: ReceiptParty;
  to: ReceiptParty;
  viaDid: Did | null;
  /** What the funding is for: a record's address, or null. */
  forUri: AtUri | null;
  /** "Donation", "Match", "Grant", or null. */
  type: string | null;
  /** The amount as money: "$100.00", "1 USDC"; null when the receipt has none. */
  amount: string | null;
  /** Gross (or fallback net) decimal before rounding, for counterparty matching. */
  rawAmount?: string;
  /** Its value and currency, for totals. */
  value: number | null;
  currency: string | null;
  /** When the payment happened (else when it was recorded): "19 Nov 2026". */
  dateLabel: string | null;
  /** The same, short, for a ledger: "19 Nov" (the year only when it isn't this one). */
  shortDateLabel: string | null;
  /** The same with the time, for the short one's tooltip: "19 Nov 2026, 08:42 UTC". */
  dateTimeLabel: string | null;
  time: number;
  /** Where it was paid: "Celo", "Ethereum", "Base", "Stripe"; null when not said. */
  network: string | null;
  /** The payment's ID, shortened ("0x5442…ee13"), and its explorer page when known. */
  transaction: { id: string; short: string; href: string | null } | null;
  notes: string | null;
};

const ledgerDate = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});

const utcDateTime = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "UTC",
});

/** "19 Nov", or "19 Nov 2025" when it isn't this year: a ledger's When. */
function formatLedgerDate(value: string, now = Date.now()): string | null {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const thisYear = date.getUTCFullYear() === new Date(now).getUTCFullYear();
  return thisYear ? ledgerDate.format(date) : (formatDate(value) ?? ledgerDate.format(date));
}

/** "19 Nov 2026, 08:42 UTC": with the time, for the short one's tooltip. */
function formatUtcDateTime(value: string | null): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : `${utcDateTime.format(date)} UTC`;
}

function toReceiptParty(value: ReceiptView["record"]["from" | "to" | "via"]): ReceiptParty {
  if (!value) return { kind: "anonymous" };
  if (app.certified.defs.did.$isTypeOf(value)) return { kind: "account", did: value.did };
  if (com.atproto.repo.strongRef.$isTypeOf(value)) {
    // An AT-URI may name its account by handle instead: that is no DID to link to.
    const did = getDidFromUri(value.uri);
    return l.isDidString(did) ? { kind: "account", did } : { kind: "anonymous" };
  }
  const text = org.hypercerts.funding.receipt.text.$isTypeOf(value) ? value.value.trim() : "";
  return text ? { kind: "text", value: text } : { kind: "anonymous" };
}

/** Block explorers by network, for an onchain payment's transaction hash. */
const EXPLORERS = new Map<string, { name: string; tx: string }>([
  ["celo", { name: "Celo", tx: "https://celoscan.io/tx/" }],
  ["eip155:42220", { name: "Celo", tx: "https://celoscan.io/tx/" }],
  ["ethereum", { name: "Ethereum", tx: "https://etherscan.io/tx/" }],
  ["eip155:1", { name: "Ethereum", tx: "https://etherscan.io/tx/" }],
  ["base", { name: "Base", tx: "https://basescan.org/tx/" }],
  ["eip155:8453", { name: "Base", tx: "https://basescan.org/tx/" }],
]);

/**
 * A wallet address as a gift post names it: shortened ("0x6C0f…E401"), and
 * linked to the address on its network's explorer when that is known.
 */
export function toWalletTarget(address: string, network: string | null): FeedTarget {
  const explorer = network ? EXPLORERS.get(network.toLowerCase()) : undefined;
  const evm = isEvmAddress(address);
  return {
    kind: "wallet",
    address,
    label: address.length > 14 ? `${address.slice(0, 6)}…${address.slice(-4)}` : address,
    href: explorer && evm ? `${explorer.tx.replace(/\/tx\/$/, "/address/")}${address}` : null,
  };
}

export function toReceipt(view: ReceiptView): Receipt {
  const record = view.record;
  const amount = record.amount || record.netAmount || null;
  const rawCurrency = record.amount ? record.currency : record.netCurrency;
  const currency = rawCurrency?.trim() || null;
  const value = amount !== null ? Number(amount) : Number.NaN;
  const when = record.occurredAt ?? record.createdAt;
  const network = record.paymentNetwork?.trim() || null;
  const explorer = network ? EXPLORERS.get(network.toLowerCase()) : undefined;
  const id = record.transactionId?.trim() || null;
  const { type } = record;
  return {
    uri: view.uri,
    recorderDid: view.did,
    from: toReceiptParty(record.from),
    to: toReceiptParty(record.to),
    viaDid: (() => {
      const via = toReceiptParty(record.via);
      return via.kind === "account" ? via.did : null;
    })(),
    forUri: record.for?.uri ?? null,
    type: type ? type.charAt(0).toUpperCase() + type.slice(1) : null,
    amount: amount !== null ? formatMoney(amount, currency) : null,
    rawAmount: amount ?? undefined,
    value: Number.isFinite(value) ? value : null,
    currency,
    dateLabel: formatDate(when),
    shortDateLabel: formatLedgerDate(when),
    dateTimeLabel: formatUtcDateTime(when),
    time: new Date(when).getTime() || 0,
    network:
      explorer?.name ?? (network ? network.charAt(0).toUpperCase() + network.slice(1) : null),
    transaction: id
      ? {
          id,
          short: id.length > 14 ? `${id.slice(0, 6)}…${id.slice(-4)}` : id,
          href: explorer && /^0x[0-9a-fA-F]{64}$/.test(id) ? `${explorer.tx}${id}` : null,
        }
      : null,
    notes: record.notes?.trim() || null,
  };
}

const PAYMENT_RAIL_LABELS = new Map(
  "onchain:Onchain|bank_transfer:Bank transfer|card:Card|direct_debit:Direct debit|mobile_money:Mobile money|payment_processor:Payment processor|cash:Cash|check:Check"
    .split("|")
    .map((entry) => entry.split(":") as [string, string]),
);

function formatPaymentRail(value: string | undefined): string | null {
  const clean = typeof value === "string" ? value.trim() : "";
  if (!clean) return null;
  const words = PAYMENT_RAIL_LABELS.get(clean.toLowerCase()) ?? clean.replace(/[_-]+/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const toValidIsoDate = (value: string | undefined): string | null =>
  typeof value === "string" && value && !Number.isNaN(new Date(value).getTime()) ? value : null;

const getViaText = (via: ReceiptView["record"]["via"]): string | null =>
  via && typeof via === "object" && "value" in via && typeof via.value === "string"
    ? via.value.trim() || null
    : null;

export function toReceiptDetail(view: ReceiptView) {
  const base = toReceipt(view);
  const record = view.record;
  const rawAmount = typeof record.amount === "string" ? record.amount.trim() : "";
  const rawNet = typeof record.netAmount === "string" ? record.netAmount.trim() : "";
  const netCurrency =
    (typeof record.netCurrency === "string" ? record.netCurrency.trim() : "") || base.currency;
  const net = rawAmount && rawNet ? formatMoney(rawNet, netCurrency) : null;
  const createdAt = toValidIsoDate(record.createdAt);
  return {
    ...base,
    cid: view.cid,
    rkey: getRkeyFromUri(view.uri),
    paymentRail: formatPaymentRail(record.paymentRail),
    netAmount: net && net !== base.amount ? net : null,
    rawNetwork:
      typeof record.paymentNetwork === "string" ? record.paymentNetwork.trim() || null : null,
    occurredAt: toValidIsoDate(record.occurredAt),
    createdAt,
    createdLabel: formatUtcDateTime(createdAt),
    viaText: getViaText(record.via),
  };
}
