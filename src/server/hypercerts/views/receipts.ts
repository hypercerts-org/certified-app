// Funding receipts.
//
// A payment from a sender to a recipient (org.hypercerts.funding.receipt),
// recorded by any party: mostly a platform that processed it (via). Sender and
// recipient are an account, a record, or free text (a wallet address); the
// sender may be absent (anonymous). `for` is what the funding relates to: a
// project, an activity or an organization.

import "server-only";

import { l } from "@atproto/lex";
import type { org } from "@hypercerts-org/api";
import { didOf, rkeyOf } from "@/lib/records/at-uri";
import { isEvmAddress } from "@/lib/records/validate";
import { formatMoney } from "./currencies";
import type { FeedTarget } from "./feed";
import { asRecord, asString, formatDate } from "./fields";

type ReceiptView = org.hypercerts.funding.getReceipt.ReceiptView;

/** A sender or recipient as a receipt names it. */
export type ReceiptParty =
  | { kind: "account"; did: string }
  | { kind: "text"; value: string }
  | { kind: "anonymous" };

export type Receipt = {
  uri: string;
  /** Who wrote the receipt (often the platform). */
  recorderDid: string;
  from: ReceiptParty;
  to: ReceiptParty;
  viaDid: string | null;
  /** What the funding is for: a record's address, or null. */
  forUri: string | null;
  /** "Donation", "Match", "Grant", or null. */
  type: string | null;
  /** The amount as money: "$100.00", "1 USDC"; null when the receipt has none. */
  amount: string | null;
  /** Its value and currency, for totals. */
  value: number | null;
  currency: string | null;
  /** When the payment happened (else when it was recorded): "19 Nov 2026". */
  date: string | null;
  /** The same, short, for a ledger: "19 Nov" (the year only when it isn't this one). */
  stamp: string | null;
  /** The same with the time, for the short one's tooltip: "19 Nov 2026, 08:42 UTC". */
  stampFull: string | null;
  time: number;
  /** Where it was paid: "Celo", "Ethereum", "Base", "Stripe"; null when not said. */
  network: string | null;
  /** The payment's ID, shortened ("0x5442…ee13"), and its explorer page when known. */
  transaction: { id: string; short: string; href: string | null } | null;
  notes: string | null;
};

const stampDay = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});

const stampFull = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "UTC",
});

/** "19 Nov", or "19 Nov 2025" when it isn't this year: a ledger's When. */
function formatStamp(value: string | null, now = Date.now()): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const thisYear = date.getUTCFullYear() === new Date(now).getUTCFullYear();
  return thisYear ? stampDay.format(date) : (formatDate(value) ?? stampDay.format(date));
}

/** "19 Nov 2026, 08:42 UTC": the stamp in full, for its tooltip. */
function formatStampFull(value: string | null): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : `${stampFull.format(date)} UTC`;
}

function party(value: unknown): ReceiptParty {
  const record = asRecord(value);
  const did = asString(record?.did);
  if (did && l.isDidString(did)) return { kind: "account", did };
  const uri = asString(record?.uri);
  if (uri?.startsWith("at://")) {
    const authority = didOf(uri);
    if (l.isDidString(authority)) return { kind: "account", did: authority };
  }
  const text = asString(record?.value)?.trim();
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
  const amount = asString(record.amount) ?? asString(record.netAmount);
  const rawCurrency =
    asString(record.amount) !== null ? asString(record.currency) : asString(record.netCurrency);
  const currency = rawCurrency?.trim() || null;
  const value = amount !== null ? Number(amount) : Number.NaN;
  const when = asString(record.occurredAt) ?? asString(record.createdAt);
  const network = asString(record.paymentNetwork)?.trim() || null;
  const explorer = network ? EXPLORERS.get(network.toLowerCase()) : undefined;
  const id = asString(record.transactionId)?.trim() || null;
  const type = asString(record.type);
  return {
    uri: view.uri,
    recorderDid: view.did,
    from: party(record.from),
    to: party(record.to),
    viaDid: (() => {
      const via = party(record.via);
      return via.kind === "account" ? via.did : null;
    })(),
    forUri: asString(asRecord(record.for)?.uri),
    type: type ? type.charAt(0).toUpperCase() + type.slice(1) : null,
    amount: amount !== null ? formatMoney(amount, currency) : null,
    value: Number.isFinite(value) ? value : null,
    currency,
    date: formatDate(when),
    stamp: formatStamp(when),
    stampFull: formatStampFull(when),
    time: when ? new Date(when).getTime() || 0 : 0,
    network:
      explorer?.name ?? (network ? network.charAt(0).toUpperCase() + network.slice(1) : null),
    transaction: id
      ? {
          id,
          short: id.length > 14 ? `${id.slice(0, 6)}…${id.slice(-4)}` : id,
          href: explorer && /^0x[0-9a-fA-F]{64}$/.test(id) ? `${explorer.tx}${id}` : null,
        }
      : null,
    notes: asString(record.notes)?.trim() || null,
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

const validIsoDate = (value: string | undefined): string | null =>
  typeof value === "string" && value && !Number.isNaN(new Date(value).getTime()) ? value : null;

const extractViaText = (via: ReceiptView["record"]["via"]): string | null =>
  via && typeof via === "object" && "value" in via && typeof via.value === "string"
    ? via.value.trim() || null
    : null;

export function toReceiptDetail(view: ReceiptView) {
  const base = toReceipt(view);
  const r = view.record;
  const rawAmount = typeof r.amount === "string" ? r.amount.trim() : "";
  const rawNet = typeof r.netAmount === "string" ? r.netAmount.trim() : "";
  const netCurr = (typeof r.netCurrency === "string" ? r.netCurrency.trim() : "") || base.currency;
  const net = rawAmount && rawNet ? formatMoney(rawNet, netCurr) : null;
  const createdAtIso = validIsoDate(r.createdAt);
  return {
    ...base,
    cid: view.cid,
    rkey: rkeyOf(view.uri),
    paymentRail: formatPaymentRail(r.paymentRail),
    netAmount: net && net !== base.amount ? net : null,
    rawNetwork: typeof r.paymentNetwork === "string" ? r.paymentNetwork.trim() || null : null,
    occurredAtIso: validIsoDate(r.occurredAt),
    createdAtIso,
    recordedStamp: formatStampFull(createdAtIso),
    viaText: extractViaText(r.via),
  };
}
