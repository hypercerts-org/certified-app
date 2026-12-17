import { describe, expect, it } from "vitest";
import {
  formatMoney,
  GAINFOREST_DID,
  isTrustedFundingReceipt,
  MAEARTH_DID,
  toReceipt,
  totalsByCurrency,
  toWalletTarget,
} from "./views";

const view = (record: Record<string, unknown>) =>
  ({
    uri: "at://did:plc:maearth/org.hypercerts.funding.receipt/1",
    did: "did:plc:maearth",
    record: { createdAt: "2026-11-19T08:50:13Z", to: { did: "did:plc:org" }, ...record },
  }) as unknown as Parameters<typeof toReceipt>[0];

describe("formatMoney", () => {
  it("shows ISO currencies as money and tokens by ticker", () => {
    expect(formatMoney("100.00", "USD")).toBe("$100.00");
    expect(formatMoney("10000", "JPY")).toBe("¥10,000");
    expect(formatMoney("0.05", "USDC")).toBe("0.05 USDC");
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
        via: { did: "did:plc:maearth" },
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
      date: "19 Nov 2026",
    });
  });

  it("keeps an anonymous sender and a wallet address apart", () => {
    expect(toReceipt(view({})).from).toEqual({ kind: "anonymous" });
    expect(toReceipt(view({ from: { value: "0xef48" } })).from).toEqual({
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

  it("drops malformed DIDs and handle-authority AT-URIs from account parties (F4)", () => {
    expect(toReceipt(view({ from: { did: "did:plc:trailing:" } })).from).toEqual({
      kind: "anonymous",
    });
    expect(
      toReceipt(view({ from: { uri: "at://example.com/org.hypercerts.claim.activity/1" } })).from,
    ).toEqual({ kind: "anonymous" });
  });
});

describe("totalsByCurrency", () => {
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
    expect(totalsByCurrency(receipts)).toEqual([
      { currency: "USD", amount: "$125.50" },
      { currency: "USDC", amount: "1 USDC" },
    ]);
  });

  it("trusts receipts recorded by the party itself or curated partner platforms (Ma Earth and GainForest), rejecting random third parties (F3, F16)", () => {
    const recipient = "did:plc:recipient111111111111111";
    const attacker = "did:plc:attacker1111111111111111";

    expect(isTrustedFundingReceipt({ recorderDid: recipient }, recipient)).toBe(true);
    expect(isTrustedFundingReceipt({ recorderDid: MAEARTH_DID }, recipient)).toBe(true);
    expect(isTrustedFundingReceipt({ recorderDid: GAINFOREST_DID }, recipient)).toBe(true);
    expect(isTrustedFundingReceipt({ recorderDid: attacker }, recipient)).toBe(false);
  });
});
