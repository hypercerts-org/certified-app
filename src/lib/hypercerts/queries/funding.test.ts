import { beforeEach, describe, expect, it, vi } from "vitest";
import { GAINFOREST_DID, MAEARTH_DID } from "../views";

const mocks = vi.hoisted(() => ({
  apiCall: vi.fn(),
  actorCards: vi.fn(async () => new Map()),
  withHandles: vi.fn(async <T>(cards: T[]) => cards),
  resolveRecordTitles: vi.fn(async () => new Map()),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ cacheLife: vi.fn(), cacheTag: vi.fn() }));
vi.mock("./actors", () => ({ actorCards: mocks.actorCards }));
vi.mock("./work", () => ({ resolveRecordTitles: mocks.resolveRecordTitles }));
vi.mock("./client", () => ({
  api: { call: mocks.apiCall },
  publicData: vi.fn(),
  read: () => ({}),
  withHandles: mocks.withHandles,
}));

const { getFundingSummary, listReceiptsPage } = await import("./funding");

const RECIPIENT = "did:plc:recipient111111111111111";
const ATTACKER = "did:plc:attacker1111111111111111";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("funding queries provenance and count filtering (F3, F16)", () => {
  it("passes trustedFundingAuthors to listReceipts and excludes untrusted and invalid receipts from totals and counts", async () => {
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
    expect(params.authors).toEqual([RECIPIENT, MAEARTH_DID, GAINFOREST_DID]);
    expect(summary.gifts).toBe(2);
    expect(summary.totals).toEqual([{ currency: "USD", amount: "$150.00" }]);
  });

  it("scopes listReceiptsPage by trusted authors for record queries", async () => {
    const projectUri = `at://${RECIPIENT}/org.hypercerts.collection/p1`;
    mocks.apiCall.mockResolvedValueOnce({ receipts: [], cursor: undefined });

    await listReceiptsPage({ for: projectUri });
    const params = mocks.apiCall.mock.calls[0]?.[1] as { forUris?: string[]; authors?: string[] };
    expect(params.forUris).toEqual([projectUri]);
    expect(params.authors).toEqual([RECIPIENT, MAEARTH_DID, GAINFOREST_DID]);
  });
});
