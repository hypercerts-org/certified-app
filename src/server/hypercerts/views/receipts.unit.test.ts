import { describe, expect, it } from "vitest";
import type { AtUri, Did } from "@/lib/records/identifiers";
import {
  BIOME_TRUST_DID,
  classifyFundingReceipts,
  formatMoney,
  GAINFOREST_DID,
  getTrustedPlatformName,
  isOtherCurrencyReceipt,
  isTrustedFundingReceipt,
  isUnlistedTokenTicker,
  isValidCurrencyCode,
  MAEARTH_DID,
  sumByCurrency,
  toReceipt,
  toWalletTarget,
} from "./index";

const account = (did: Did) => ({ $type: "app.certified.defs#did", did });
const view = (record: Record<string, unknown>) =>
  ({
    uri: "at://did:plc:maearth/org.hypercerts.funding.receipt/1",
    did: "did:plc:maearth",
    record: { createdAt: "2026-11-19T08:50:13Z", to: account("did:plc:org"), ...record },
  }) as unknown as Parameters<typeof toReceipt>[0];

describe("formatMoney", () => {
  it("shows ISO currencies as money and tokens (including 3-letter tickers) by ticker", () => {
    expect(formatMoney("100.00", "USD")).toBe("$100.00");
    expect(formatMoney("10000", "JPY")).toBe("¥10,000");
    expect(formatMoney("0.05", "USDC")).toBe("0.05 USDC");
    expect(formatMoney("0.0005", "ETH")).toBe("0.0005 ETH");
    expect(formatMoney("20", "BNB")).toBe("20 BNB");
    expect(formatMoney("1", null)).toBe("1");
  });
});

describe("toReceipt", () => {
  it("reads a platform's donation: sender, recipient, platform, project", () => {
    const receipt = toReceipt(
      view({
        amount: "100.00",
        currency: "USD",
        type: "donation",
        from: { $type: "app.certified.defs#did", did: "did:plc:donor" },
        via: account("did:plc:maearth"),
        for: { uri: "at://did:plc:org/org.hypercerts.collection/p1", cid: "x" },
        occurredAt: "2026-11-19T08:42:42Z",
      }),
    );
    expect(receipt).toMatchObject({
      amount: "$100.00",
      type: "Donation",
      from: { kind: "account", did: "did:plc:donor" },
      to: { kind: "account", did: "did:plc:org" },
      viaDid: "did:plc:maearth",
      forUri: "at://did:plc:org/org.hypercerts.collection/p1",
      dateLabel: "19 Nov 2026",
    });
  });

  it("keeps an anonymous sender and a wallet address apart", () => {
    expect(toReceipt(view({})).from).toEqual({ kind: "anonymous" });
    expect(
      toReceipt(view({ from: { $type: "org.hypercerts.funding.receipt#text", value: "0xef48" } }))
        .from,
    ).toEqual({
      kind: "text",
      value: "0xef48",
    });
  });

  it("links an onchain transaction to its explorer", () => {
    const hash = `0x${"ab".repeat(32)}`;
    const receipt = toReceipt(
      view({ amount: "1", currency: "USDC", paymentNetwork: "celo", transactionId: hash }),
    );
    expect(receipt.network).toBe("Celo");
    expect(receipt.transaction).toEqual({
      id: hash,
      short: "0xabab…abab",
      href: `https://celoscan.io/tx/${hash}`,
    });
  });

  it("links nothing it can't verify", () => {
    const receipt = toReceipt(view({ paymentNetwork: "stripe", transactionId: "pi_123" }));
    expect(receipt.transaction).toEqual({ id: "pi_123", short: "pi_123", href: null });
  });

  it("does not crash on Object.prototype keys like constructor or __proto__ in paymentNetwork (F13)", () => {
    const wallet = `0x${"a".repeat(40)}`;
    const txHash = `0x${"b".repeat(64)}`;
    for (const network of ["constructor", "__proto__", "toString"]) {
      const target = toWalletTarget(wallet, network);
      expect(target.kind === "wallet" ? target.href : undefined).toBeNull();
      const receipt = toReceipt(view({ paymentNetwork: network, transactionId: txHash }));
      expect(receipt.transaction?.href).toBeNull();
    }
  });

  it("names no account for a record addressed by handle (F4)", () => {
    const from = {
      $type: "com.atproto.repo.strongRef",
      uri: "at://example.com/org.hypercerts.claim.activity/1",
    };
    expect(toReceipt(view({ from })).from).toEqual({ kind: "anonymous" });
  });
});

describe("counterparty matching", () => {
  const owner = "did:web:recipient.test" as const;
  const donor = "did:web:sender.test" as const;
  function pair(claim: Record<string, unknown>, confirmation: Record<string, unknown>) {
    const receipt = (did: Did, fields: Record<string, unknown>) => ({
      ...toReceipt(view({ from: account(donor), to: account(owner), ...fields })),
      recorderDid: did,
      uri: `at://${did}/org.hypercerts.funding.receipt/gift` as const,
    });
    return classifyFundingReceipts(
      [receipt(owner, claim), receipt(donor, confirmation)],
      owner,
    ).map((entry) => entry.provenance);
  }

  it("distinguishes one wei even when the displayed and JS amounts are identical", () => {
    const claim = { amount: "1.000000000000000001", currency: "ETH" };
    expect(pair(claim, { amount: "1", currency: "ETH" })).toEqual(["recipient", "sender"]);
    expect(pair(claim, { netAmount: "1000000000000000001e-18", netCurrency: "eth" })).toEqual([
      "both",
    ]);
    expect(
      pair({ amount: "2", currency: "ETH" }, { amount: "+00200.00e-2", currency: "ETH" }),
    ).toEqual(["both"]);
    expect(
      pair({ amount: ".001", currency: "USD" }, { amount: "0.00100", currency: "USD" }),
    ).toEqual(["both"]);
  });

  it("keeps malformed amounts separate from unpriced gifts", () => {
    expect(pair({}, {})).toEqual(["both"]);
    expect(pair({}, { amount: "NaN" })).toEqual(["recipient", "sender"]);
    expect(pair({ amount: "1", currency: "USD" }, { amount: "0x1", currency: "USD" })).toEqual([
      "recipient",
      "sender",
    ]);
  });

  it("excludes project self-transfers even if the other party names the DID as text", () => {
    const gift = { for: { uri: `at://${owner}/org.hypercerts.collection/project` } };
    const self = { ...gift, to: account(donor) };
    const alias = { ...gift, to: { $type: "org.hypercerts.funding.receipt#text", value: donor } };
    expect(pair(self, alias)).toEqual(["recipient", "sender"]);
    expect(pair(alias, self)).toEqual(["recipient", "sender"]);
  });
});

describe("sumByCurrency", () => {
  it("adds up each currency, largest first, ignoring negative or invalid amounts/currencies (F3)", () => {
    const receipts = [
      toReceipt(view({ amount: "100", currency: "USD" })),
      toReceipt(view({ amount: "25.5", currency: "USD" })),
      toReceipt(view({ amount: "-999", currency: "USD" })),
      toReceipt(view({ amount: "0", currency: "USD" })),
      toReceipt(view({ amount: "999999", currency: "FAKE CURRENCY!" })),
      toReceipt(view({ amount: "1", currency: "USDC" })),
      toReceipt(view({})),
    ];
    expect(sumByCurrency(receipts)).toEqual([
      { currency: "USD", amount: "$125.50" },
      { currency: "USDC", amount: "1 USDC" },
    ]);
  });

  it("trusts receipts recorded by the party itself or curated partner platforms (Ma Earth, GainForest, and Biome Trust), rejecting random third parties (F3, F16)", () => {
    const recipient = "did:plc:recipient111111111111111" as const;
    const attacker = "did:plc:attacker1111111111111111" as const;

    expect(isTrustedFundingReceipt({ recorderDid: recipient }, recipient)).toBe(true);
    expect(isTrustedFundingReceipt({ recorderDid: MAEARTH_DID }, recipient)).toBe(true);
    expect(isTrustedFundingReceipt({ recorderDid: GAINFOREST_DID }, recipient)).toBe(true);
    expect(isTrustedFundingReceipt({ recorderDid: BIOME_TRUST_DID }, recipient)).toBe(true);
    expect(getTrustedPlatformName(BIOME_TRUST_DID)).toBe("Biome Trust");
    expect(isTrustedFundingReceipt({ recorderDid: attacker }, recipient)).toBe(false);
  });

  it("accepts known ISO 4217 currencies and curated token tickers while rejecting arbitrary strings (#329)", () => {
    for (const valid of ["USD", "EUR", "JPY", "KES", "USDC", "ETH", "CELO", "GLO", "G$"]) {
      expect(isValidCurrencyCode(valid)).toBe(true);
    }
    for (const invalid of ["FAKECOIN99", "XYZ123", "BOGUS CURRENCY!", "", null, undefined]) {
      expect(isValidCurrencyCode(invalid)).toBe(false);
    }
  });

  it("classifies platform, both-sides, sender-only, recipient-only, and third-party receipts (#329)", () => {
    const recipient = "did:plc:recipient111111111111111" as const;
    const donor = "did:plc:donor111111111111111111111" as const;
    const other = "did:plc:other111111111111111111111" as const;
    const makeReceipt = (uri: AtUri, did: Did, amount: string) =>
      toReceipt({
        uri,
        did,
        record: {
          createdAt: "2026-11-19T08:50:13Z",
          from: account(donor),
          to: account(recipient),
          amount,
          currency: "USD",
        },
      } as unknown as Parameters<typeof toReceipt>[0]);

    const classified = classifyFundingReceipts(
      [
        makeReceipt("at://did:plc:ma/r/1", MAEARTH_DID, "100"),
        makeReceipt("at://did:plc:rec/r/both", recipient, "200"),
        makeReceipt("at://did:plc:don/r/both", donor, "200"),
        makeReceipt("at://did:plc:don/r/sender-only", donor, "300"),
        makeReceipt("at://did:plc:rec/r/recipient-only", recipient, "400"),
        makeReceipt("at://did:plc:oth/r/other", other, "500"),
      ],
      recipient,
    );
    expect(classified.map((c) => [c.receipt.uri, c.provenance])).toEqual([
      ["at://did:plc:ma/r/1", "platform"],
      ["at://did:plc:rec/r/both", "both"],
      ["at://did:plc:don/r/sender-only", "sender"],
      ["at://did:plc:rec/r/recipient-only", "recipient"],
      ["at://did:plc:oth/r/other", "other"],
    ]);

    // Multiset pairing: 2 identical recipient receipts + 1 sender receipt -> 1 "both" + 1 "recipient";
    // self-transfer (from === to) stays recipient-only; duplicate URIs are deduplicated.
    const selfTransfer = toReceipt({
      uri: "at://did:plc:rec/r/self",
      did: recipient,
      record: {
        createdAt: "2026-11-19T08:50:13Z",
        from: account(recipient),
        to: account(recipient),
        amount: "999",
        currency: "usd",
      },
    } as unknown as Parameters<typeof toReceipt>[0]);
    const extra = classifyFundingReceipts(
      [
        makeReceipt("at://did:plc:ma/r/1", MAEARTH_DID, "100"),
        makeReceipt("at://did:plc:ma/r/1", MAEARTH_DID, "100"),
        makeReceipt("at://did:plc:rec/r/dup1", recipient, "50"),
        makeReceipt("at://did:plc:rec/r/dup2", recipient, "50"),
        makeReceipt("at://did:plc:don/r/dup1", donor, "50"),
        selfTransfer,
      ],
      recipient,
    );
    expect(extra.map((c) => [c.receipt.uri, c.provenance])).toEqual([
      ["at://did:plc:ma/r/1", "platform"],
      ["at://did:plc:rec/r/dup1", "both"],
      ["at://did:plc:rec/r/dup2", "recipient"],
      ["at://did:plc:rec/r/self", "recipient"],
    ]);
    expect(
      sumByCurrency([selfTransfer, makeReceipt("at://did:plc:ma/r/1", MAEARTH_DID, "100")]),
    ).toEqual([{ currency: "USD", amount: "$1,099.00" }]);
  });

  it("distinguishes clean unlisted token tickers from known currencies and malformed strings (#343)", () => {
    for (const unlisted of ["NEWTOKEN", "TKN2", "MY.TOK", "A_B-C$"]) {
      expect(isUnlistedTokenTicker(unlisted)).toBe(true);
    }
    for (const notUnlisted of [
      "USD",
      "USDC",
      "ETH",
      "BNB",
      "A",
      "1TKN",
      "BOGUS CURRENCY!",
      "TOOLONGTOKEN1",
      "",
      null,
      undefined,
    ]) {
      expect(isUnlistedTokenTicker(notUnlisted)).toBe(false);
    }
    expect(isOtherCurrencyReceipt(toReceipt(view({ amount: "10", currency: "NEWTOKEN" })))).toBe(
      true,
    );
    expect(isOtherCurrencyReceipt(toReceipt(view({ amount: "0", currency: "NEWTOKEN" })))).toBe(
      false,
    );
    expect(isOtherCurrencyReceipt(toReceipt(view({ amount: "-5", currency: "NEWTOKEN" })))).toBe(
      false,
    );
    expect(isOtherCurrencyReceipt(toReceipt(view({ amount: "10", currency: "USD" })))).toBe(false);
  });
});
