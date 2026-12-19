import { describe, expect, it } from "vitest";
import { GAINFOREST_DID, MAEARTH_DID, TRUSTED_FUNDING_PLATFORMS } from "../views";
import {
  buildNetworkFundingDataset,
  classifyNetworkReceipts,
  parseUniqueReceiptViews,
  selectHydrationTargets,
} from "./network-funding-encode";

const DONOR_DID = "did:plc:donor22222222222222222222";
const RECIPIENT_DID = "did:plc:recip22222222222222222222";
const THIRD_DID = "did:plc:rando33333333333333333333";
const PROJ_URI = `at://${RECIPIENT_DID}/org.hypercerts.collection/3ktest1`;

function makeRawView(opts: {
  uri: string;
  authorDid: string;
  from: { $type: string; did?: string; value?: string };
  to: { $type: string; did?: string; value?: string };
  amount?: string;
  currency?: string;
  forUri?: string;
  occurredAt?: string;
}) {
  return {
    uri: opts.uri,
    cid: "bafyreiexample",
    did: opts.authorDid,
    indexedAt: opts.occurredAt ?? "2026-12-01T00:00:00.000Z",
    author: { did: opts.authorDid },
    record: {
      $type: "org.hypercerts.funding.receipt",
      from: opts.from,
      to: opts.to,
      amount: opts.amount,
      currency: opts.currency,
      for: opts.forUri ? { uri: opts.forUri, cid: "bafyproj" } : undefined,
      occurredAt: opts.occurredAt ?? "2026-12-01T00:00:00.000Z",
      createdAt: opts.occurredAt ?? "2026-12-01T00:00:00.000Z",
    },
  } as Parameters<typeof buildNetworkFundingDataset>[0]["rawViews"][number];
}

describe("buildNetworkFundingDataset", () => {
  it("classifies curated platforms only as platform, pairs both-sides confirmations without double-counting, and rejects negative/bogus values", () => {
    const rawViews = [
      // Curated platform (Ma Earth)
      makeRawView({
        uri: `at://${MAEARTH_DID}/org.hypercerts.funding.receipt/p1`,
        authorDid: MAEARTH_DID,
        from: { $type: "org.hypercerts.funding.receipt#didAccount", did: DONOR_DID },
        to: { $type: "org.hypercerts.funding.receipt#didAccount", did: RECIPIENT_DID },
        amount: "250",
        currency: "usd",
        forUri: PROJ_URI,
      }),
      // Curated platform (GainForest)
      makeRawView({
        uri: `at://${GAINFOREST_DID}/org.hypercerts.funding.receipt/p2`,
        authorDid: GAINFOREST_DID,
        from: { $type: "org.hypercerts.funding.receipt#didAccount", did: DONOR_DID },
        to: { $type: "org.hypercerts.funding.receipt#didAccount", did: RECIPIENT_DID },
        amount: "50",
        currency: "USDC",
        forUri: PROJ_URI,
      }),
      // Sender + Recipient pair -> deduplicated single "both" (provCode = 1)
      makeRawView({
        uri: `at://${DONOR_DID}/org.hypercerts.funding.receipt/s1`,
        authorDid: DONOR_DID,
        from: { $type: "org.hypercerts.funding.receipt#didAccount", did: DONOR_DID },
        to: { $type: "org.hypercerts.funding.receipt#didAccount", did: RECIPIENT_DID },
        amount: "100",
        currency: "USD",
        forUri: PROJ_URI,
      }),
      makeRawView({
        uri: `at://${RECIPIENT_DID}/org.hypercerts.funding.receipt/r1`,
        authorDid: RECIPIENT_DID,
        from: { $type: "org.hypercerts.funding.receipt#didAccount", did: DONOR_DID },
        to: { $type: "org.hypercerts.funding.receipt#didAccount", did: RECIPIENT_DID },
        amount: "100",
        currency: "USD",
        forUri: PROJ_URI,
      }),
      // Arbitrary third-party publisher -> must be "other" (provCode = 4), never "platform"
      makeRawView({
        uri: `at://${THIRD_DID}/org.hypercerts.funding.receipt/o1`,
        authorDid: THIRD_DID,
        from: { $type: "org.hypercerts.funding.receipt#didAccount", did: DONOR_DID },
        to: { $type: "org.hypercerts.funding.receipt#didAccount", did: RECIPIENT_DID },
        amount: "999",
        currency: "USD",
      }),
      // Negative amount -> rejected
      makeRawView({
        uri: `at://${MAEARTH_DID}/org.hypercerts.funding.receipt/bad1`,
        authorDid: MAEARTH_DID,
        from: { $type: "org.hypercerts.funding.receipt#didAccount", did: DONOR_DID },
        to: { $type: "org.hypercerts.funding.receipt#didAccount", did: RECIPIENT_DID },
        amount: "-500",
        currency: "USD",
      }),
      // Unlisted token -> counted in unlistedTokenCount, not summed into currencies
      makeRawView({
        uri: `at://${MAEARTH_DID}/org.hypercerts.funding.receipt/tok1`,
        authorDid: MAEARTH_DID,
        from: { $type: "org.hypercerts.funding.receipt#didAccount", did: DONOR_DID },
        to: { $type: "org.hypercerts.funding.receipt#didAccount", did: RECIPIENT_DID },
        amount: "10",
        currency: "FOOCOIN",
      }),
    ];

    const ds = buildNetworkFundingDataset({
      rawViews,
      hydratedActors: new Map(),
      resolvedHandles: new Map(),
      resolvedTitles: new Map(),
      platformTruncated: false,
      communityTruncated: false,
      counterpartyTruncated: false,
      partialError: false,
    });

    // Only curated platforms with receipts appear in platforms[], with curated display names.
    expect(ds.platforms.map((p) => p.label)).toEqual(["Ma Earth", "GainForest"]);
    // 4 valid receipts (2 platform + 1 paired "both" + 1 "other"); negative rejected, unlisted separated.
    expect(ds.receipts).toHaveLength(4);
    expect(ds.unlistedTokenCount).toBe(1);
    expect(ds.currencies).toEqual(["USD", "USDC"]);
    const provCodes = ds.receipts.map((t) => t[2]).sort();
    expect(provCodes).toEqual([0, 0, 1, 4]);
    // Project missing from resolvedTitles still gets a valid deterministic route, never "#".
    expect(ds.projects[0]?.[2]).toBe(`/${RECIPIENT_DID}/project/3ktest1`);
  });

  it("ranks verified currencies ahead of unverified spam, prioritizes verified hydration targets, scopes unlisted counts to verified receipts, and bounds free text", () => {
    const spammerDid = "did:plc:spammer9999999999999999";
    const longPartyText = "A".repeat(250);
    const rawViews = [
      // Verified platform receipt in USD (1 receipt)
      makeRawView({
        uri: `at://${MAEARTH_DID}/org.hypercerts.funding.receipt/v1`,
        authorDid: MAEARTH_DID,
        from: { $type: "org.hypercerts.funding.receipt#didAccount", did: DONOR_DID },
        to: { $type: "org.hypercerts.funding.receipt#didAccount", did: RECIPIENT_DID },
        amount: "50",
        currency: "USD",
        forUri: PROJ_URI,
        occurredAt: "2026-01-01T00:00:00.000Z",
      }),
      // Unverified bulk spam in EUR (3 receipts, future-dated) + unlisted spam token + huge text label
      makeRawView({
        uri: `at://${spammerDid}/org.hypercerts.funding.receipt/s1`,
        authorDid: spammerDid,
        from: { $type: "org.hypercerts.funding.receipt#didAccount", did: spammerDid },
        to: { $type: "org.hypercerts.funding.receipt#textAccount", value: longPartyText },
        amount: "999999",
        currency: "EUR",
        occurredAt: "2030-01-01T00:00:00.000Z",
      }),
      makeRawView({
        uri: `at://${spammerDid}/org.hypercerts.funding.receipt/s2`,
        authorDid: spammerDid,
        from: { $type: "org.hypercerts.funding.receipt#didAccount", did: spammerDid },
        to: { $type: "org.hypercerts.funding.receipt#didAccount", did: THIRD_DID },
        amount: "999999",
        currency: "EUR",
        occurredAt: "2030-01-02T00:00:00.000Z",
      }),
      makeRawView({
        uri: `at://${spammerDid}/org.hypercerts.funding.receipt/s3`,
        authorDid: spammerDid,
        from: { $type: "org.hypercerts.funding.receipt#didAccount", did: spammerDid },
        to: { $type: "org.hypercerts.funding.receipt#didAccount", did: THIRD_DID },
        amount: "10",
        currency: "SPAMTOKEN",
        occurredAt: "2030-01-03T00:00:00.000Z",
      }),
    ];

    const parsed = parseUniqueReceiptViews(rawViews);
    const classified = classifyNetworkReceipts(parsed.receipts);
    // Trusted platforms + RECIPIENT_DID + DONOR_DID fill the cap; spammerDid & THIRD_DID stay out.
    const targets = selectHydrationTargets(classified, TRUSTED_FUNDING_PLATFORMS.length + 2);
    // Verified DIDs (MAEARTH, DONOR, RECIPIENT) must fill hydration slots before spammerDid/THIRD_DID.
    expect(targets.didsToHydrate).toContain(MAEARTH_DID);
    expect(targets.didsToHydrate).toContain(DONOR_DID);
    expect(targets.didsToHydrate).toContain(RECIPIENT_DID);
    expect(targets.didsToHydrate).not.toContain(spammerDid);

    const ds = buildNetworkFundingDataset({
      rawViews,
      hydratedActors: new Map(),
      resolvedHandles: new Map(),
      resolvedTitles: new Map(),
      platformTruncated: false,
      communityTruncated: false,
      counterpartyTruncated: false,
      partialError: false,
    });

    // USD (verified) must remain default currencies[0] ahead of higher-count unverified EUR spam.
    expect(ds.currencies[0]).toBe("USD");
    expect(ds.currencies[1]).toBe("EUR");
    // Unverified spam token is NOT surfaced in verified unlistedTokenCount.
    expect(ds.unlistedTokenCount).toBe(0);
    // Free-text party labels are bounded to <= 120 chars.
    expect(ds.partyTexts[0]?.length).toBeLessThanOrEqual(120);
  });

  it("zeroes out-of-range crafted occurredAt timestamps (year >= 2100 / 10000)", () => {
    const ds = buildNetworkFundingDataset({
      rawViews: [
        makeRawView({
          uri: `at://${MAEARTH_DID}/org.hypercerts.funding.receipt/yr10k`,
          authorDid: MAEARTH_DID,
          from: { $type: "org.hypercerts.funding.receipt#didAccount", did: DONOR_DID },
          to: { $type: "org.hypercerts.funding.receipt#didAccount", did: RECIPIENT_DID },
          amount: "25",
          currency: "USD",
          occurredAt: "+010000-01-01T00:00:00.000Z",
        }),
      ],
      hydratedActors: new Map(),
      resolvedHandles: new Map(),
      resolvedTitles: new Map(),
      platformTruncated: false,
      communityTruncated: false,
      counterpartyTruncated: false,
      partialError: false,
    });
    expect(ds.receipts[0]?.[10]).toBe(0);
  });
});
