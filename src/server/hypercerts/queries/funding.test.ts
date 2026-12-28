import { beforeEach, describe, expect, it, vi } from "vitest";
import { BIOME_TRUST_DID, GAINFOREST_DID, MAEARTH_DID } from "../views";

const mocks = vi.hoisted(() => ({
  apiCall: vi.fn(),
  cacheLife: vi.fn(),
  actorCards: vi.fn(async () => new Map()),
  withHandles: vi.fn(async <T>(cards: T[]) => cards),
  getRecordTitles: vi.fn(async () => new Map()),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ cacheLife: mocks.cacheLife, cacheTag: vi.fn() }));
vi.mock("./actors", () => ({ actorCards: mocks.actorCards }));
vi.mock("./record-titles", () => ({ getRecordTitles: mocks.getRecordTitles }));
vi.mock("./client", () => ({
  api: { call: mocks.apiCall },
  requestOptions: () => ({}),
  withHandles: mocks.withHandles,
}));

const { getFundingSummary, getReceipts } = await import("./funding");

const RECIPIENT = "did:plc:recipient111111111111111";
const DONOR = "did:plc:donor111111111111111111111";
const ATTACKER = "did:plc:attacker1111111111111111";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("funding queries provenance and count filtering (F3, F16, #329)", () => {
  it("counts platform-recorded receipts in headline totals, names platforms, and excludes invalid/third-party receipts", async () => {
    mocks.apiCall.mockResolvedValueOnce({
      receipts: [
        {
          uri: `at://${MAEARTH_DID}/org.hypercerts.funding.receipt/1`,
          did: MAEARTH_DID,
          author: { did: MAEARTH_DID },
          record: { amount: "100", currency: "USD", createdAt: "2026-11-01T00:00:00Z" },
        },
        {
          uri: `at://${GAINFOREST_DID}/org.hypercerts.funding.receipt/2`,
          did: GAINFOREST_DID,
          author: { did: GAINFOREST_DID },
          record: { amount: "50", currency: "USD", createdAt: "2026-11-02T00:00:00Z" },
        },
        {
          uri: `at://${BIOME_TRUST_DID}/org.hypercerts.funding.receipt/2b`,
          did: BIOME_TRUST_DID,
          author: { did: BIOME_TRUST_DID },
          record: {
            from: { did: BIOME_TRUST_DID },
            to: { did: RECIPIENT },
            amount: "25",
            currency: "USD",
            createdAt: "2026-11-02T12:00:00Z",
          },
        },
        // Malformed negative and bogus-currency receipts must not increment gift count.
        {
          uri: `at://${MAEARTH_DID}/org.hypercerts.funding.receipt/3`,
          did: MAEARTH_DID,
          author: { did: MAEARTH_DID },
          record: { amount: "-500", currency: "USD", createdAt: "2026-11-03T00:00:00Z" },
        },
        {
          uri: `at://${MAEARTH_DID}/org.hypercerts.funding.receipt/4`,
          did: MAEARTH_DID,
          author: { did: MAEARTH_DID },
          record: { amount: "999", currency: "BOGUS CURRENCY!", createdAt: "2026-11-04T00:00:00Z" },
        },
        // Unlisted clean token ticker is surfaced via otherCurrencyGifts rather than silently dropped.
        {
          uri: `at://${MAEARTH_DID}/org.hypercerts.funding.receipt/4b`,
          did: MAEARTH_DID,
          author: { did: MAEARTH_DID },
          record: { amount: "42", currency: "NEWTOKEN", createdAt: "2026-11-04T00:01:00Z" },
        },
        // Untrusted third-party recorder filtered client-side too.
        {
          uri: `at://${ATTACKER}/org.hypercerts.funding.receipt/5`,
          did: ATTACKER,
          author: { did: ATTACKER },
          record: { amount: "1000000", currency: "USD", createdAt: "2026-11-05T00:00:00Z" },
        },
      ],
      cursor: undefined,
    });

    const summary = await getFundingSummary({ to: RECIPIENT });
    const params = mocks.apiCall.mock.calls[0]?.[1] as { to?: string[]; authors?: string[] };
    expect(params.to).toEqual([RECIPIENT]);
    expect(params.authors).toEqual([RECIPIENT, MAEARTH_DID, GAINFOREST_DID, BIOME_TRUST_DID]);
    expect(summary.gifts).toBe(4);
    expect(summary.otherCurrencyGifts).toBe(1);
    expect(summary.totals).toEqual([{ currency: "USD", amount: "$175.00" }]);
    expect(summary.recordedBy).toEqual(["Ma Earth", "GainForest", "Biome Trust"]);
    expect(summary.recipientOnlyGifts).toBe(0);
    expect(summary.recipientOnlyTotals).toEqual([]);
    // No recipient-recorded receipts -> no extra confirmation query.
    expect(mocks.apiCall).toHaveBeenCalledTimes(1);
  });

  it("prevents a recipient naming a trusted platform as sender from double-counting platform receipts", async () => {
    mocks.apiCall.mockResolvedValueOnce({
      receipts: [
        {
          uri: `at://${MAEARTH_DID}/org.hypercerts.funding.receipt/1`,
          did: MAEARTH_DID,
          author: { did: MAEARTH_DID },
          record: { amount: "100", currency: "USD", createdAt: "2026-11-01T00:00:00Z" },
        },
        {
          uri: `at://${RECIPIENT}/org.hypercerts.funding.receipt/spoof`,
          did: RECIPIENT,
          author: { did: RECIPIENT },
          record: {
            from: { did: MAEARTH_DID },
            to: { did: RECIPIENT },
            amount: "100",
            currency: "USD",
            createdAt: "2026-11-01T00:00:00Z",
          },
        },
      ],
      cursor: undefined,
    });

    const summary = await getFundingSummary({ to: RECIPIENT });
    expect(mocks.apiCall).toHaveBeenCalledTimes(1);
    expect(summary.gifts).toBe(1);
    expect(summary.totals).toEqual([{ currency: "USD", amount: "$100.00" }]);
    expect(summary.recipientOnlyGifts).toBe(1);
    expect(summary.recipientOnlyTotals).toEqual([{ currency: "USD", amount: "$100.00" }]);
  });

  it("pairs both-sides receipts on { for: projectUri } even when `to` is omitted and normalizes currency case", async () => {
    const projectUri = `at://${RECIPIENT}/org.hypercerts.collection/p1`;
    mocks.apiCall
      .mockResolvedValueOnce({
        receipts: [
          {
            uri: `at://${RECIPIENT}/org.hypercerts.funding.receipt/p-rec`,
            did: RECIPIENT,
            author: { did: RECIPIENT },
            record: {
              from: { did: DONOR },
              for: { uri: projectUri },
              amount: "75",
              currency: "usd",
              createdAt: "2026-11-09T00:00:00Z",
            },
          },
        ],
        cursor: undefined,
      })
      .mockResolvedValueOnce({
        receipts: [
          {
            uri: `at://${DONOR}/org.hypercerts.funding.receipt/p-don`,
            did: DONOR,
            author: { did: DONOR },
            record: {
              from: { did: DONOR },
              for: { uri: projectUri },
              amount: "75",
              currency: "USD",
              createdAt: "2026-11-09T00:05:00Z",
            },
          },
        ],
        cursor: undefined,
      });

    const summary = await getFundingSummary({ for: projectUri });
    expect(summary.gifts).toBe(1);
    expect(summary.totals).toEqual([{ currency: "USD", amount: "$75.00" }]);
    expect(summary.recordedBy).toEqual(["both sides"]);
    expect(summary.recipientOnlyGifts).toBe(0);
  });

  it("keeps recipient-only receipts out of headline received totals and promotes both-sides confirmed receipts once", async () => {
    mocks.apiCall
      // Primary query: recipient recorded two gifts (one matched by donor, one unconfirmed).
      .mockResolvedValueOnce({
        receipts: [
          {
            uri: `at://${RECIPIENT}/org.hypercerts.funding.receipt/both-1`,
            did: RECIPIENT,
            author: { did: RECIPIENT },
            record: {
              from: { did: DONOR },
              to: { did: RECIPIENT },
              amount: "200",
              currency: "USD",
              createdAt: "2026-11-06T00:00:00Z",
            },
          },
          {
            uri: `at://${RECIPIENT}/org.hypercerts.funding.receipt/self-only`,
            did: RECIPIENT,
            author: { did: RECIPIENT },
            record: {
              from: { did: DONOR },
              to: { did: RECIPIENT },
              amount: "50000",
              currency: "USD",
              createdAt: "2026-11-07T00:00:00Z",
            },
          },
        ],
        cursor: undefined,
      })
      // Sender confirmation query: donor confirms the $200 transfer, plus an unmatched sender-only $999 claim.
      .mockResolvedValueOnce({
        receipts: [
          {
            uri: `at://${DONOR}/org.hypercerts.funding.receipt/donor-confirm`,
            did: DONOR,
            author: { did: DONOR },
            record: {
              from: { did: DONOR },
              to: { did: RECIPIENT },
              amount: "200",
              currency: "USD",
              createdAt: "2026-11-06T00:05:00Z",
            },
          },
          {
            uri: `at://${DONOR}/org.hypercerts.funding.receipt/sender-only`,
            did: DONOR,
            author: { did: DONOR },
            record: {
              from: { did: DONOR },
              to: { did: RECIPIENT },
              amount: "999",
              currency: "USD",
              createdAt: "2026-11-08T00:00:00Z",
            },
          },
        ],
        cursor: undefined,
      });

    const summary = await getFundingSummary({ to: RECIPIENT });
    // Only the both-sides $200 gift counts in headline totals (once, not doubled).
    expect(summary.gifts).toBe(1);
    expect(summary.totals).toEqual([{ currency: "USD", amount: "$200.00" }]);
    // The recipient-only $50,000 claim stays separated so it can never inflate headline totals.
    expect(summary.recipientOnlyGifts).toBe(1);
    expect(summary.recipientOnlyTotals).toEqual([{ currency: "USD", amount: "$50,000.00" }]);
  });

  it("keeps sender-recorded receipts out of headline given totals, so a platform's name never labels a self-reported sum", async () => {
    // A partner platform recorded one small gift from the donor.
    const platformGift = {
      uri: `at://${MAEARTH_DID}/org.hypercerts.funding.receipt/g-1`,
      did: MAEARTH_DID,
      author: { did: MAEARTH_DID },
      record: {
        from: { did: DONOR },
        to: { did: RECIPIENT },
        amount: "1",
        currency: "USD",
        createdAt: "2026-11-11T00:00:00Z",
      },
    };
    // The donor recorded a large gift itself: nobody else attests it.
    const selfRecordedGift = {
      uri: `at://${DONOR}/org.hypercerts.funding.receipt/g-self`,
      did: DONOR,
      author: { did: DONOR },
      record: {
        from: { did: DONOR },
        to: { did: RECIPIENT },
        amount: "10000000",
        currency: "USD",
        createdAt: "2026-11-12T00:00:00Z",
      },
    };

    mocks.apiCall.mockResolvedValueOnce({
      receipts: [platformGift, selfRecordedGift],
      cursor: undefined,
    });
    const summary = await getFundingSummary({ from: DONOR });
    // The headline the platform's name is put on sums only what the platform recorded.
    expect(summary.gifts).toBe(1);
    expect(summary.totals).toEqual([{ currency: "USD", amount: "$1.00" }]);
    expect(summary.recordedBy).toEqual(["Ma Earth"]);
    // The self-reported $10,000,000 is still shown, apart from the headline.
    expect(summary.senderRecordedGifts).toBe(1);
    expect(summary.senderRecordedTotals).toEqual([{ currency: "USD", amount: "$10,000,000.00" }]);
    expect(summary.recipientOnlyGifts).toBe(0);

    // Without any platform receipt there is no headline given total at all.
    mocks.apiCall.mockResolvedValueOnce({ receipts: [selfRecordedGift], cursor: undefined });
    const selfOnly = await getFundingSummary({ from: DONOR });
    expect(selfOnly.gifts).toBe(0);
    expect(selfOnly.totals).toEqual([]);
    expect(selfOnly.recordedBy).toEqual([]);
    expect(selfOnly.senderRecordedTotals).toEqual([{ currency: "USD", amount: "$10,000,000.00" }]);
  });

  it("scopes getReceipts by trusted authors and annotates provenance on each row", async () => {
    const projectUri = `at://${RECIPIENT}/org.hypercerts.collection/p1`;
    mocks.apiCall.mockResolvedValueOnce({
      receipts: [
        {
          uri: `at://${MAEARTH_DID}/org.hypercerts.funding.receipt/1`,
          did: MAEARTH_DID,
          author: { did: MAEARTH_DID },
          record: { amount: "25", currency: "USD", createdAt: "2026-11-01T00:00:00Z" },
        },
        {
          uri: `at://${RECIPIENT}/org.hypercerts.funding.receipt/2`,
          did: RECIPIENT,
          author: { did: RECIPIENT },
          record: { amount: "100", currency: "USD", createdAt: "2026-11-02T00:00:00Z" },
        },
      ],
      cursor: undefined,
    });

    const page = await getReceipts({ for: projectUri });
    const params = mocks.apiCall.mock.calls[0]?.[1] as { forUris?: string[]; authors?: string[] };
    expect(params.forUris).toEqual([projectUri]);
    expect(params.authors).toEqual([RECIPIENT, MAEARTH_DID, GAINFOREST_DID, BIOME_TRUST_DID]);
    expect(
      page.items.map((row) => ({ provenance: row.provenance, platform: row.platformName })),
    ).toEqual([
      { provenance: "platform", platform: "Ma Earth" },
      { provenance: "recipient", platform: null },
    ]);
  });

  it("pages sender confirmation lookups and sets capped when sender count exceeds MAX_CONFIRMATION_SENDERS (#343)", async () => {
    const recipientReceipts = Array.from({ length: 51 }, (_, i) => {
      const donor = `did:plc:donor${String(i).padStart(19, "0")}`;
      return {
        uri: `at://${RECIPIENT}/org.hypercerts.funding.receipt/r-${i}`,
        did: RECIPIENT,
        author: { did: RECIPIENT },
        record: {
          from: { did: donor },
          to: { did: RECIPIENT },
          amount: "10",
          currency: "BNB",
          createdAt: "2026-11-10T00:00:00Z",
        },
      };
    });
    const donor0 = `did:plc:donor${String(0).padStart(19, "0")}`;
    const donor1 = `did:plc:donor${String(1).padStart(19, "0")}`;
    mocks.apiCall
      .mockResolvedValueOnce({ receipts: recipientReceipts, cursor: undefined })
      .mockResolvedValueOnce({
        receipts: [
          {
            uri: `at://${donor0}/org.hypercerts.funding.receipt/c-0`,
            did: donor0,
            author: { did: donor0 },
            record: {
              from: { did: donor0 },
              to: { did: RECIPIENT },
              amount: "10",
              currency: "BNB",
              createdAt: "2026-11-10T00:01:00Z",
            },
          },
        ],
        cursor: "confirm-page-2",
      })
      .mockResolvedValueOnce({
        receipts: [
          {
            uri: `at://${donor1}/org.hypercerts.funding.receipt/c-1`,
            did: donor1,
            author: { did: donor1 },
            record: {
              from: { did: donor1 },
              to: { did: RECIPIENT },
              amount: "10",
              currency: "BNB",
              createdAt: "2026-11-10T00:02:00Z",
            },
          },
        ],
        cursor: undefined,
      });

    const summary = await getFundingSummary({ to: RECIPIENT });
    expect(summary.gifts).toBe(2);
    expect(summary.totals).toEqual([{ currency: "BNB", amount: "20 BNB" }]);
    expect(summary.recipientOnlyGifts).toBe(49);
    expect(summary.capped).toBe(true);
  });

  it("marks summary capped when sender confirmation lookup fails or hits page cap while preserving platform totals (#343)", async () => {
    const primary = {
      receipts: [
        {
          uri: `at://${MAEARTH_DID}/org.hypercerts.funding.receipt/p-1`,
          did: MAEARTH_DID,
          author: { did: MAEARTH_DID },
          record: { amount: "50", currency: "USD", createdAt: "2026-11-10T00:00:00Z" },
        },
        {
          uri: `at://${RECIPIENT}/org.hypercerts.funding.receipt/r-1`,
          did: RECIPIENT,
          author: { did: RECIPIENT },
          record: {
            from: { did: DONOR },
            to: { did: RECIPIENT },
            amount: "25",
            currency: "USD",
            createdAt: "2026-11-10T00:01:00Z",
          },
        },
      ],
      cursor: undefined,
    };

    // Case 1: confirmation lookup rejects -> capped: true, platform & recipient totals preserved,
    // and cached only briefly (never for hours).
    mocks.apiCall.mockResolvedValueOnce(primary).mockRejectedValueOnce(new Error("upstream 503"));
    const failedSummary = await getFundingSummary({ to: RECIPIENT });
    expect(failedSummary.capped).toBe(true);
    expect(failedSummary.gifts).toBe(1);
    expect(failedSummary.totals).toEqual([{ currency: "USD", amount: "$50.00" }]);
    expect(failedSummary.recipientOnlyGifts).toBe(1);
    expect(mocks.cacheLife).toHaveBeenLastCalledWith("brief");

    // Case 2: confirmation lookup hits MAX_CONFIRMATION_PAGES (20) with cursor still set -> capped: true.
    vi.clearAllMocks();
    let confirmCalls = 0;
    mocks.apiCall.mockImplementation(async () => {
      if (confirmCalls === 0) {
        confirmCalls++;
        return primary;
      }
      confirmCalls++;
      return { receipts: [], cursor: `page-${confirmCalls}` };
    });
    const pagedSummary = await getFundingSummary({ to: RECIPIENT });
    expect(pagedSummary.capped).toBe(true);
    expect(pagedSummary.gifts).toBe(1);
    expect(pagedSummary.recipientOnlyGifts).toBe(1);
    expect(mocks.cacheLife).toHaveBeenLastCalledWith("hours");
  });

  it("surfaces confirmationCapped on getReceipts when sender confirmations fail or hit caps (#532)", async () => {
    const recipientReceipt = {
      uri: `at://${RECIPIENT}/org.hypercerts.funding.receipt/r-1`,
      did: RECIPIENT,
      author: { did: RECIPIENT },
      record: {
        from: { did: DONOR },
        to: { did: RECIPIENT },
        amount: "25",
        currency: "USD",
        createdAt: "2026-11-10T00:01:00Z",
      },
    };

    // Case 1: complete confirmation lookup -> confirmationCapped: false.
    mocks.apiCall
      .mockResolvedValueOnce({ receipts: [recipientReceipt], cursor: undefined })
      .mockResolvedValueOnce({ receipts: [], cursor: undefined });
    const completePage = await getReceipts({ to: RECIPIENT });
    expect(completePage.confirmationCapped).toBe(false);
    expect(completePage.items).toHaveLength(1);
    expect(mocks.cacheLife).toHaveBeenLastCalledWith("public");

    // Case 2: sender confirmation lookup fails -> confirmationCapped: true and brief cache.
    vi.clearAllMocks();
    mocks.apiCall
      .mockResolvedValueOnce({ receipts: [recipientReceipt], cursor: undefined })
      .mockRejectedValueOnce(new Error("upstream 503"));
    const failedPage = await getReceipts({ to: RECIPIENT });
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
    const pagedPage = await getReceipts({ to: RECIPIENT });
    expect(pagedPage.confirmationCapped).toBe(true);
    expect(pagedPage.items).toHaveLength(1);
    expect(mocks.cacheLife).toHaveBeenLastCalledWith("public");
  });
});
