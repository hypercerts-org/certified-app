import { beforeEach, describe, expect, it, vi } from "vitest";
import { BIOME_TRUST_DID, GAINFOREST_DID, MAEARTH_DID } from "../views";
import { getFundingSummary, getReceipts, hasFunding } from "./funding";

const mocks = vi.hoisted(() => ({ apiCall: vi.fn(), callView: vi.fn(), cacheLife: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ cacheLife: mocks.cacheLife, cacheTag: vi.fn() }));
vi.mock("@/server/external/views-service", () => ({ callView: mocks.callView }));
vi.mock("./actors", () => ({ actorCards: async () => new Map() }));
vi.mock("./record-titles", () => ({ getRecordTitles: async () => new Map() }));
vi.mock("./client", () => ({
  api: { call: mocks.apiCall },
  requestOptions: () => ({}),
  withHandles: async <T>(cards: T[]) => cards,
}));

const owner = "did:web:recipient.test";
const donor = "did:web:sender.test";
const project = `at://${owner}/org.hypercerts.collection/p1`;
const activity = `at://${owner}/org.hypercerts.claim.activity/a1`;
const trustedRecorders = [MAEARTH_DID, GAINFOREST_DID, BIOME_TRUST_DID];
const empty = {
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

beforeEach(() => {
  vi.resetAllMocks();
});

describe("funding summaries", () => {
  it("keeps the ledger discoverable without a displayable total or a separate probe", async () => {
    mocks.callView
      .mockResolvedValueOnce({ ...empty, hasReceipts: true })
      .mockResolvedValueOnce(empty);
    expect(await hasFunding({ to: owner })).toBe(true);
    expect(await hasFunding({ from: donor })).toBe(false);
    expect(mocks.apiCall).not.toHaveBeenCalled();
  });

  it.each([
    { to: owner },
    { from: donor },
    { by: MAEARTH_DID },
    { for: project },
    { for: activity },
  ])("reads %o in one Views request and never promotes the party to a platform", async (filter) => {
    mocks.callView.mockResolvedValueOnce(empty);
    expect(await getFundingSummary(filter)).toMatchObject({
      gifts: 0,
      totals: [],
      hasReceipts: false,
    });
    expect(mocks.callView).toHaveBeenCalledExactlyOnceWith("getFundingSummary", {
      filter,
      trustedRecorders,
    });
    expect(mocks.apiCall).not.toHaveBeenCalled();
  });

  it("keeps currencies and self-reports separate, preserves cents and counts unlisted gifts", async () => {
    mocks.callView.mockResolvedValueOnce({
      ...empty,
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
      platforms: trustedRecorders,
      bothSides: true,
    });
    expect(await getFundingSummary({ to: owner })).toEqual({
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
      ...empty,
      hasReceipts: true,
      senderRecordedGifts: 1,
      senderRecordedTotals: [{ currency: "USD", amount: "10000000", gifts: 1 }],
    });
    expect(await getFundingSummary({ from: donor })).toMatchObject({
      gifts: 0,
      totals: [],
      recordedBy: [],
      senderRecordedGifts: 1,
      senderRecordedTotals: [{ currency: "USD", amount: "$10,000,000.00" }],
    });
  });

  it("propagates unavailable or malformed answers without a zero or legacy fallback", async () => {
    mocks.callView
      .mockRejectedValueOnce(new Error("unavailable"))
      .mockResolvedValueOnce({ ...empty, anonymousGifts: -1 })
      .mockResolvedValueOnce({ ...empty, totals: [{ currency: "USD", amount: "NaN", gifts: 1 }] })
      .mockResolvedValueOnce({ ...empty, totals: [{ currency: "USD", amount: 25, gifts: 1 }] });
    await expect(getFundingSummary({ to: owner })).rejects.toThrow("unavailable");
    await expect(getFundingSummary({ to: owner })).rejects.toThrow();
    await expect(getFundingSummary({ to: owner })).rejects.toThrow();
    await expect(getFundingSummary({ to: owner })).rejects.toThrow();
    expect(mocks.apiCall).not.toHaveBeenCalled();
  });

  it("surfaces confirmationCapped on getReceipts when sender confirmations fail or hit caps (#532)", async () => {
    const recipientReceipt = {
      uri: `at://${owner}/org.hypercerts.funding.receipt/r-1`,
      did: owner,
      author: { did: owner },
      record: {
        from: { did: donor },
        to: { did: owner },
        amount: "25",
        currency: "USD",
        createdAt: "2026-11-10T00:01:00Z",
      },
    };

    // Case 1: complete confirmation lookup -> confirmationCapped: false.
    mocks.apiCall
      .mockResolvedValueOnce({ receipts: [recipientReceipt], cursor: undefined })
      .mockResolvedValueOnce({ receipts: [], cursor: undefined });
    const completePage = await getReceipts({ to: owner });
    expect(completePage.confirmationCapped).toBe(false);
    expect(completePage.items).toHaveLength(1);
    expect(mocks.cacheLife).toHaveBeenLastCalledWith("public");

    // Case 2: sender confirmation lookup fails -> confirmationCapped: true and brief cache.
    vi.clearAllMocks();
    mocks.apiCall
      .mockResolvedValueOnce({ receipts: [recipientReceipt], cursor: undefined })
      .mockRejectedValueOnce(new Error("upstream 503"));
    const failedPage = await getReceipts({ to: owner });
    expect(failedPage.confirmationCapped).toBe(true);
    expect(failedPage.items).toHaveLength(1);
    expect(mocks.cacheLife).toHaveBeenLastCalledWith("brief");

    // Case 3: confirmation lookup hits MAX_CONFIRMATION_PAGES (20) with cursor remaining -> confirmationCapped: true.
    vi.clearAllMocks();
    let calls = 0;
    mocks.apiCall.mockImplementation(async () => {
      calls++;
      if (calls === 1) return { receipts: [recipientReceipt], cursor: undefined };
      return { receipts: [], cursor: `confirm-page-${calls}` };
    });
    const pagedPage = await getReceipts({ to: owner });
    expect(pagedPage.confirmationCapped).toBe(true);
    expect(pagedPage.items).toHaveLength(1);
    expect(mocks.cacheLife).toHaveBeenLastCalledWith("public");

    // Case 4: the lookup runs out of time -> brief cache: the next try may get further.
    vi.clearAllMocks();
    calls = 0;
    const now = vi.spyOn(Date, "now");
    const start = Date.now();
    now.mockImplementation(() => start + calls * 20_000);
    const slowPage = await getReceipts({ to: owner });
    now.mockRestore();
    expect(slowPage.confirmationCapped).toBe(true);
    expect(mocks.cacheLife).toHaveBeenLastCalledWith("brief");
  });
});

const receipt = (did: string, key: string, from?: string) => ({
  uri: `at://${did}/org.hypercerts.funding.receipt/${key}`,
  did,
  author: { did },
  record: {
    from: from && { did: from },
    for: { uri: project },
    amount: "25",
    currency: "USD",
    createdAt: "2026-11-01T00:00:00Z",
  },
});

it("still pages the ledger by trusted authors and annotates each row independently", async () => {
  mocks.apiCall
    .mockResolvedValueOnce({
      receipts: [
        receipt(MAEARTH_DID, "1"),
        receipt(owner, "2", donor),
        receipt(owner, "3", donor),
        receipt("did:web:untrusted.test", "4"),
      ],
      cursor: "next",
    })
    .mockResolvedValueOnce({ receipts: [receipt(donor, "confirmation", donor)] });
  const page = await getReceipts({ for: project });
  expect(mocks.apiCall.mock.calls[0]?.[1]).toMatchObject({
    forUris: [project],
    authors: [owner, ...trustedRecorders],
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

// Without the sender's side a gift shows as self-reported: true only until the
// lookup works again, so it must not be kept as long as a complete answer.
it("keeps receipts only briefly when their confirmations couldn't be read", async () => {
  mocks.apiCall
    .mockResolvedValueOnce({ receipts: [receipt(owner, "1", donor)] })
    .mockRejectedValueOnce(new Error("upstream 503"));
  expect((await getReceipts({ for: project })).items[0]?.provenance).toBe("recipient");
  expect(mocks.cacheLife).toHaveBeenCalledExactlyOnceWith("brief");

  mocks.cacheLife.mockClear();
  mocks.apiCall
    .mockResolvedValueOnce({ receipts: [receipt(owner, "1", donor)] })
    .mockResolvedValueOnce({ receipts: [receipt(donor, "2", donor)] });
  expect((await getReceipts({ for: project })).items[0]?.provenance).toBe("both");
  expect(mocks.cacheLife).toHaveBeenCalledExactlyOnceWith("public");
});
