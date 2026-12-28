import { beforeEach, describe, expect, it, vi } from "vitest";
import { BIOME_TRUST_DID, GAINFOREST_DID, MAEARTH_DID } from "../views";

const mocks = vi.hoisted(() => ({ apiCall: vi.fn(), callView: vi.fn(), cacheLife: vi.fn() }));

vi.mock("next/cache", () => ({ cacheLife: mocks.cacheLife, cacheTag: vi.fn() }));
vi.mock("@/server/external/views-service", () => ({ callView: mocks.callView }));
vi.mock("./actors", () => ({ actorCards: async () => new Map() }));
vi.mock("./record-titles", () => ({ getRecordTitles: async () => new Map() }));
vi.mock("./client", () => ({
  api: { call: mocks.apiCall },
  requestOptions: () => ({}),
  withHandles: async <T>(cards: T[]) => cards,
}));

import { getFundingSummary, getReceipts, hasFunding } from "./funding";

const OWNER = "did:web:recipient.test";
const DONOR = "did:web:sender.test";
const PROJECT = `at://${OWNER}/org.hypercerts.collection/p1`;
const ACTIVITY = `at://${OWNER}/org.hypercerts.claim.activity/a1`;
const TRUSTED_RECORDERS = [MAEARTH_DID, GAINFOREST_DID, BIOME_TRUST_DID];

const EMPTY_SUMMARY = {
  hasReceipts: false,
  gifts: 0,
  totals: [],
  namedDonors: 0,
  anonymousGifts: 0,
  recipientOnlyGifts: 0,
  recipientOnlyTotals: [],
  senderRecordedGifts: 0,
  senderRecordedTotals: [],
  platforms: [],
  bothSides: false,
};

const receipt = (did: string, key: string, from?: string) => ({
  uri: `at://${did}/org.hypercerts.funding.receipt/${key}`,
  did,
  author: { did },
  record: {
    from: from && { did: from },
    for: { uri: PROJECT },
    amount: "25",
    currency: "USD",
    createdAt: "2026-11-01T00:00:00Z",
  },
});

beforeEach(() => {
  vi.resetAllMocks();
});

describe("funding summaries", () => {
  it("keeps the ledger discoverable without a displayable total or a separate probe", async () => {
    mocks.callView
      .mockResolvedValueOnce({ ...EMPTY_SUMMARY, hasReceipts: true })
      .mockResolvedValueOnce(EMPTY_SUMMARY);

    expect(await hasFunding({ to: OWNER })).toBe(true);
    expect(await hasFunding({ from: DONOR })).toBe(false);
    expect(mocks.apiCall).not.toHaveBeenCalled();
  });

  it.each([
    { to: OWNER },
    { from: DONOR },
    { by: MAEARTH_DID },
    { for: PROJECT },
    { for: ACTIVITY },
  ])("reads %o in one Views request and passes only trusted platform recorders", async (filter) => {
    mocks.callView.mockResolvedValueOnce(EMPTY_SUMMARY);

    expect(await getFundingSummary(filter)).toMatchObject({
      gifts: 0,
      totals: [],
      hasReceipts: false,
    });
    expect(mocks.callView).toHaveBeenCalledExactlyOnceWith("getFundingSummary", {
      filter,
      trustedRecorders: TRUSTED_RECORDERS,
    });
    expect(mocks.apiCall).not.toHaveBeenCalled();
  });

  it("keeps currencies and self-reports separate, preserves big-decimal precision, and counts unlisted gifts", async () => {
    mocks.callView.mockResolvedValueOnce({
      ...EMPTY_SUMMARY,
      hasReceipts: true,
      gifts: 6,
      totals: [
        { amount: "9007199254740993.01", currency: "USD", gifts: 1 },
        { amount: "15", currency: "NEWTOKEN", gifts: 2 },
        { amount: "1.000001", currency: "USDC", gifts: 1 },
      ],
      namedDonors: 2,
      anonymousGifts: 3,
      recipientOnlyGifts: 2,
      recipientOnlyTotals: [
        { amount: "50000", currency: "USD", gifts: 1 },
        { amount: "1", currency: "NEWTOKEN", gifts: 1 },
      ],
      platforms: TRUSTED_RECORDERS,
      bothSides: true,
    });

    expect(await getFundingSummary({ to: OWNER })).toEqual({
      totals: [
        { currency: "USD", amount: "$9,007,199,254,740,993.01" },
        { currency: "USDC", amount: "1.000001 USDC" },
      ],
      gifts: 6,
      namedDonors: 2,
      anonymousGifts: 3,
      otherCurrencyGifts: 2,
      recordedBy: ["Ma Earth", "GainForest", "Biome Trust", "both sides"],
      recipientOnlyGifts: 2,
      recipientOnlyTotals: [{ currency: "USD", amount: "$50,000.00" }],
      senderRecordedTotals: [],
      senderRecordedGifts: 0,
      hasReceipts: true,
    });
  });

  it("never labels the sender's own report as platform funding", async () => {
    mocks.callView.mockResolvedValueOnce({
      ...EMPTY_SUMMARY,
      hasReceipts: true,
      senderRecordedGifts: 1,
      senderRecordedTotals: [{ currency: "USD", amount: "10000000", gifts: 1 }],
    });

    expect(await getFundingSummary({ from: DONOR })).toMatchObject({
      gifts: 0,
      totals: [],
      recordedBy: [],
      senderRecordedGifts: 1,
      senderRecordedTotals: [{ currency: "USD", amount: "$10,000,000.00" }],
    });
  });

  it("rejects unavailable or malformed Views answers without falling back to zeros or the legacy API", async () => {
    mocks.callView
      .mockRejectedValueOnce(new Error("unavailable"))
      .mockResolvedValueOnce({ ...EMPTY_SUMMARY, anonymousGifts: -1 })
      .mockResolvedValueOnce({
        ...EMPTY_SUMMARY,
        totals: [{ currency: "USD", amount: "NaN", gifts: 1 }],
      })
      .mockResolvedValueOnce({
        ...EMPTY_SUMMARY,
        totals: [{ currency: "USD", amount: 25, gifts: 1 }],
      });

    await expect(getFundingSummary({ to: OWNER })).rejects.toThrow("unavailable");
    await expect(getFundingSummary({ to: OWNER })).rejects.toThrow();
    await expect(getFundingSummary({ to: OWNER })).rejects.toThrow();
    await expect(getFundingSummary({ to: OWNER })).rejects.toThrow();
    expect(mocks.apiCall).not.toHaveBeenCalled();
  });
});

describe("getReceipts", () => {
  it("pages the ledger by trusted authors and annotates each receipt's provenance independently", async () => {
    mocks.apiCall
      .mockResolvedValueOnce({
        receipts: [
          receipt(MAEARTH_DID, "1"),
          receipt(OWNER, "2", DONOR),
          receipt(OWNER, "3", DONOR),
          receipt("did:web:untrusted.test", "4"),
        ],
        cursor: "next",
      })
      .mockResolvedValueOnce({ receipts: [receipt(DONOR, "confirmation", DONOR)] });

    const page = await getReceipts({ for: PROJECT });
    expect(mocks.apiCall.mock.calls[0]?.[1]).toMatchObject({
      forUris: [PROJECT],
      authors: [OWNER, ...TRUSTED_RECORDERS],
      limit: 50,
    });
    expect(page.cursor).toBe("next");
    expect(page.items.map(({ provenance, platformName }) => [provenance, platformName])).toEqual([
      ["platform", "Ma Earth"],
      ["both", null],
      ["recipient", null],
    ]);
    expect(mocks.callView).not.toHaveBeenCalled();
  });

  it("downgrades cacheLife to brief and flags confirmationsUnavailable when sender confirmations cannot be read", async () => {
    mocks.apiCall
      .mockResolvedValueOnce({ receipts: [receipt(OWNER, "1", DONOR)] })
      .mockRejectedValueOnce(new Error("upstream 503"));

    const page = await getReceipts({ for: PROJECT });
    expect(page.items[0]?.provenance).toBe("recipient");
    expect(page.confirmationsUnavailable).toBe(true);
    expect(mocks.cacheLife).toHaveBeenCalledExactlyOnceWith("brief");
  });

  it("uses public cacheLife and omits confirmationsUnavailable when sender confirmations resolve cleanly", async () => {
    mocks.apiCall
      .mockResolvedValueOnce({ receipts: [receipt(OWNER, "1", DONOR)] })
      .mockResolvedValueOnce({ receipts: [receipt(DONOR, "2", DONOR)] });

    const page = await getReceipts({ for: PROJECT });
    expect(page.items[0]?.provenance).toBe("both");
    expect(page.confirmationsUnavailable).toBeUndefined();
    expect(mocks.cacheLife).toHaveBeenCalledExactlyOnceWith("public");
  });
});
