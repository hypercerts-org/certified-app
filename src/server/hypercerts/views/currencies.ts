// Currencies in funding receipts: which count towards totals, how amounts are
// written, and the totals themselves.

import "server-only";

import { numberFormat } from "./fields";
import type { Receipt } from "./receipts";

const KNOWN_ISO_CURRENCIES: ReadonlySet<string> = new Set(
  typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("currency") : [],
);

const KNOWN_TOKEN_TICKERS: ReadonlySet<string> = new Set([
  "USDC",
  "USDC.E",
  "USDBC",
  "USDT",
  "DAI",
  "SDAI",
  "FRAX",
  "LUSD",
  "GHO",
  "TUSD",
  "USDM",
  "EURC",
  "EURE",
  "EURA",
  "USDS",
  "USDE",
  "PYUSD",
  "XDAI",
  "ETH",
  "WETH",
  "STETH",
  "WSTETH",
  "CBETH",
  "RETH",
  "BTC",
  "WBTC",
  "TBTC",
  "CELO",
  "CUSD",
  "CEUR",
  "CREAL",
  "CKES",
  "CCOP",
  "EXOF",
  "GLO",
  "USDGLO",
  "BNB",
  "XRP",
  "ADA",
  "NEAR",
  "XLM",
  "DOT",
  "ATOM",
  "SUI",
  "APT",
  "SOL",
  "AVAX",
  "MATIC",
  "POL",
  "OP",
  "ARB",
  "STRK",
  "SEI",
  "TIA",
  "INJ",
  "OSMO",
  "LINK",
  "UNI",
  "AAVE",
  "MKR",
  "LDO",
  "CRV",
  "ENS",
  "GRT",
  "SAFE",
  "COW",
  "LTC",
  "BCH",
  "TON",
  "TRX",
  "ALGO",
  "HBAR",
  "VET",
  "XTZ",
  "MINA",
  "KAS",
  "ICP",
  "STX",
  "FIL",
  "GNO",
  "GIV",
  "GTC",
  "GLM",
  "GOOD",
  "OCT",
  "REGEN",
  "BCT",
  "NCT",
  "KLIMA",
  "MCO2",
  "G$",
]);

const TOKEN_TICKER_SYNTAX = /^[A-Za-z][A-Za-z0-9.$_-]{1,11}$/;

/** Known ISO 4217 currency code or curated token ticker. */
export function isValidCurrencyCode(currency: string | null | undefined): currency is string {
  if (typeof currency !== "string") return false;
  const upper = currency.trim().toUpperCase();
  if (!upper) return false;
  return KNOWN_ISO_CURRENCIES.has(upper) || KNOWN_TOKEN_TICKERS.has(upper);
}

/**
 * Clean token ticker syntax that is not in the known ISO 4217 / curated token
 * allowlist. Receipts in unlisted tokens are surfaced as an explicit "other
 * token" count rather than silently dropped from funding summaries.
 */
export function isUnlistedTokenTicker(currency: string | null | undefined): currency is string {
  if (typeof currency !== "string") return false;
  const trimmed = currency.trim();
  if (!trimmed || isValidCurrencyCode(trimmed)) return false;
  return TOKEN_TICKER_SYNTAX.test(trimmed);
}

/**
 * Whether a receipt carries a positive finite amount in an unlisted clean token
 * ticker (excluded from currency-summed totals, surfaced as "other tokens").
 */
export function isOtherCurrencyReceipt(receipt: Pick<Receipt, "value" | "currency">): boolean {
  return (
    receipt.value !== null &&
    Number.isFinite(receipt.value) &&
    receipt.value > 0 &&
    isUnlistedTokenTicker(receipt.currency)
  );
}

/**
 * Whether a receipt carries either a valid positive monetary amount with a
 * known currency or clean unlisted token ticker, or no amount/currency at all
 * (in-kind/unpriced). Rejects malformed negative, zero, non-finite, or
 * bogus-currency records so they are excluded from both totals and counts.
 */
export function isCountableFundingReceipt(receipt: Pick<Receipt, "value" | "currency">): boolean {
  if (receipt.value === null && receipt.currency === null) return true;
  return (
    receipt.value !== null &&
    Number.isFinite(receipt.value) &&
    receipt.value > 0 &&
    (isValidCurrencyCode(receipt.currency) || isUnlistedTokenTicker(receipt.currency))
  );
}

/**
 * An amount in its currency: ISO 4217 codes as money ("$100.00", "¥10,000"),
 * anything else (a token) as a number and its ticker ("1 USDC", "0.05 USDC").
 */
export function formatMoney(amount: string, currency: string | null): string {
  const normalizedCurrency = currency?.trim() || null;
  if (!Number.isFinite(Number(amount))) {
    return normalizedCurrency ? `${amount} ${normalizedCurrency}` : amount;
  }
  // Intl accepts decimal strings directly, preserving cents above Number.MAX_SAFE_INTEGER.
  const value = amount as Intl.StringNumericLiteral;
  const isoCandidate = normalizedCurrency?.toUpperCase();
  if (isoCandidate && KNOWN_ISO_CURRENCIES.has(isoCandidate)) {
    try {
      return new Intl.NumberFormat("en", { style: "currency", currency: isoCandidate }).format(
        value,
      );
    } catch {
      // Not a currency Intl knows: shown as a token.
    }
  }
  const number = numberFormat.format(value);
  return normalizedCurrency ? `${number} ${normalizedCurrency}` : number;
}

/** Totals by currency, largest first: positive finite amounts in valid currencies only. */
export function totalsByCurrency(receipts: Receipt[]): { currency: string; amount: string }[] {
  const sums = new Map<string, number>();
  for (const receipt of receipts) {
    if (
      receipt.value === null ||
      !Number.isFinite(receipt.value) ||
      receipt.value <= 0 ||
      !isValidCurrencyCode(receipt.currency)
    ) {
      continue;
    }
    const currency = receipt.currency.trim().toUpperCase();
    sums.set(currency, (sums.get(currency) ?? 0) + receipt.value);
  }
  return [...sums.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([currency, sum]) => ({ currency, amount: formatMoney(String(sum), currency) }));
}
