import { describe, expect, it } from "vitest";
import { GAINFOREST_DID, MAEARTH_DID } from "../views";
import { buildNetworkFundingDataset } from "./network-funding-encode";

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
});
