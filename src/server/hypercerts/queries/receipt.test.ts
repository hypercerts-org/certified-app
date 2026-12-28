import { beforeEach, describe, expect, it, vi } from "vitest";
import { MAEARTH_DID } from "../views";

const mocks = vi.hoisted(() => ({
  apiCall: vi.fn(),
  readOrNull: vi.fn(),
  missingData: vi.fn(),
  cacheLife: vi.fn(),
  actorCards: vi.fn(async () => new Map()),
  withHandles: vi.fn(async <T>(cards: T[]) => cards),
  resolveRecordTitles: vi.fn(async () => new Map()),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ cacheLife: mocks.cacheLife, cacheTag: vi.fn() }));
vi.mock("./actors", () => ({ actorCards: mocks.actorCards }));
vi.mock("./record-titles", () => ({ resolveRecordTitles: mocks.resolveRecordTitles }));
vi.mock("./client", () => ({
  api: { call: mocks.apiCall },
  missingData: mocks.missingData,
  publicData: vi.fn(),
  read: () => ({}),
  readOrNull: mocks.readOrNull,
  withHandles: mocks.withHandles,
}));

const { getReceipt } = await import("./receipt");

const RECIPIENT = "did:plc:recipient111111111111111";
const DONOR = "did:plc:donor111111111111111111111";
const ATTACKER = "did:plc:attacker1111111111111111";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("getReceipt", () => {
  it("returns null and marks missingData when the receipt is not found", async () => {
    mocks.readOrNull.mockResolvedValueOnce(null);
    const receipt = await getReceipt(`at://${MAEARTH_DID}/org.hypercerts.funding.receipt/missing`);
    expect(receipt).toBeNull();
    expect(mocks.missingData).toHaveBeenCalledTimes(1);
  });

  it("hydrates a platform-recorded receipt with parties, funded target, payment rail, net amount, and via without extra confirmation queries", async () => {
    const projectUri = `at://${RECIPIENT}/org.hypercerts.collection/p1`;
    const txHash = `0x${"cd".repeat(32)}`;
    const donorCard = {
      did: DONOR,
      handle: "donor.example",
      displayName: "Donor Name",
      description: null,
      avatarUrl: null,
      isOrganization: false,
    };
    const recipientCard = {
      did: RECIPIENT,
      handle: "recipient.example",
      displayName: "Recipient Org",
      description: null,
      avatarUrl: null,
      isOrganization: true,
    };

    mocks.readOrNull.mockResolvedValueOnce({
      receipt: {
        uri: `at://${MAEARTH_DID}/org.hypercerts.funding.receipt/3rec1`,
        cid: "bafyreicid1",
        did: MAEARTH_DID,
        author: { did: MAEARTH_DID, handle: "maearth.com" },
        record: {
          from: { did: DONOR },
          to: { did: RECIPIENT },
          via: { value: "Open Collective" },
          for: { uri: projectUri, cid: "bafyreiproj" },
          type: "donation",
          amount: "250",
          currency: "USD",
          netAmount: "242.50",
          netCurrency: "USD",
          paymentRail: "bank_transfer",
          paymentNetwork: "celo",
          transactionId: txHash,
          notes: "For watershed restoration",
          occurredAt: "2026-11-10T10:00:00Z",
          createdAt: "2026-11-10T10:01:00Z",
        },
      },
    });
    mocks.actorCards.mockResolvedValueOnce(
      new Map([
        [DONOR, donorCard],
        [RECIPIENT, recipientCard],
      ]),
    );
    mocks.resolveRecordTitles.mockResolvedValueOnce(
      new Map([[projectUri, { title: "Watershed Project", href: `/${RECIPIENT}/project/p1` }]]),
    );

    const receipt = await getReceipt(`at://${MAEARTH_DID}/org.hypercerts.funding.receipt/3rec1`);
    expect(receipt).not.toBeNull();
    expect(receipt).toMatchObject({
      uri: `at://${MAEARTH_DID}/org.hypercerts.funding.receipt/3rec1`,
      cid: "bafyreicid1",
      rkey: "3rec1",
      provenance: "platform",
      platformName: "Ma Earth",
      amount: "$250.00",
      netAmount: "$242.50",
      type: "Donation",
      paymentRail: "Bank transfer",
      network: "Celo",
      rawNetwork: "celo",
      notes: "For watershed restoration",
      viaText: "Open Collective",
      fromActor: donorCard,
      toActor: recipientCard,
      forTitle: "Watershed Project",
      forHref: `/${RECIPIENT}/project/p1`,
      counterpartyUri: null,
    });
    expect(receipt?.transaction?.href).toBe(`https://celoscan.io/tx/${txHash}`);
    expect(mocks.apiCall).not.toHaveBeenCalled();
  });

  it("upgrades recipient-recorded and sender-recorded receipts to both-sides when a matching counterparty receipt exists", async () => {
    const recipientUri = `at://${RECIPIENT}/org.hypercerts.funding.receipt/rec-both`;
    const senderUri = `at://${DONOR}/org.hypercerts.funding.receipt/don-both`;

    mocks.readOrNull.mockResolvedValueOnce({
      receipt: {
        uri: recipientUri,
        cid: "bafyrec",
        did: RECIPIENT,
        author: { did: RECIPIENT },
        record: {
          from: { did: DONOR },
          to: { did: RECIPIENT },
          amount: "500",
          currency: "USD",
          netAmount: "500",
          netCurrency: "USD",
          paymentRail: "custom_rail",
          createdAt: "2026-11-12T00:00:00Z",
        },
      },
    });
    mocks.apiCall.mockResolvedValueOnce({
      receipts: [
        {
          uri: senderUri,
          did: DONOR,
          author: { did: DONOR },
          record: {
            from: { did: DONOR },
            to: { did: RECIPIENT },
            amount: "500",
            currency: "USD",
            createdAt: "2026-11-12T00:02:00Z",
          },
        },
      ],
    });
    const recDetail = await getReceipt(recipientUri);
    expect(recDetail?.provenance).toBe("both");
    expect(recDetail?.counterpartyUri).toBe(senderUri);
    expect(recDetail?.netAmount).toBeNull();
    expect(recDetail?.paymentRail).toBe("Custom rail");

    vi.clearAllMocks();
    mocks.readOrNull.mockResolvedValueOnce({
      receipt: {
        uri: senderUri,
        cid: "bafydon",
        did: DONOR,
        author: { did: DONOR },
        record: {
          from: { did: DONOR },
          to: { did: RECIPIENT },
          amount: "500",
          currency: "USD",
          createdAt: "2026-11-12T00:02:00Z",
        },
      },
    });
    mocks.apiCall.mockResolvedValueOnce({ receipts: [], cursor: "page-2" }).mockResolvedValueOnce({
      receipts: [
        {
          uri: recipientUri,
          did: RECIPIENT,
          author: { did: RECIPIENT },
          record: {
            from: { did: DONOR },
            to: { did: RECIPIENT },
            amount: "500",
            currency: "USD",
            createdAt: "2026-11-12T00:00:00Z",
          },
        },
      ],
      cursor: undefined,
    });
    const senderDetail = await getReceipt(senderUri);
    expect(senderDetail?.provenance).toBe("both");
    expect(senderDetail?.counterpartyUri).toBe(recipientUri);
    expect(mocks.apiCall).toHaveBeenCalledTimes(2);
    expect(mocks.apiCall.mock.calls[0]?.[1]).toMatchObject({
      to: [RECIPIENT],
      from: [DONOR],
      authors: [RECIPIENT],
    });
    expect(mocks.apiCall.mock.calls[1]?.[1]).toMatchObject({ cursor: "page-2" });
  });

  it("classifies third-party receipts as other and falls back gracefully if counterparty lookup fails", async () => {
    const otherUri = `at://${ATTACKER}/org.hypercerts.funding.receipt/other-1`;
    mocks.readOrNull.mockResolvedValueOnce({
      receipt: {
        uri: otherUri,
        cid: "bafyother",
        did: ATTACKER,
        author: { did: ATTACKER },
        record: {
          from: { did: DONOR },
          to: { did: RECIPIENT },
          amount: "100",
          currency: "USD",
          createdAt: "2026-11-12T00:00:00Z",
        },
      },
    });
    const otherDetail = await getReceipt(otherUri);
    expect(otherDetail?.provenance).toBe("other");
    expect(mocks.apiCall).not.toHaveBeenCalled();

    vi.clearAllMocks();
    const recOnlyUri = `at://${RECIPIENT}/org.hypercerts.funding.receipt/rec-only`;
    mocks.readOrNull.mockResolvedValueOnce({
      receipt: {
        uri: recOnlyUri,
        cid: "bafyreconly",
        did: RECIPIENT,
        author: { did: RECIPIENT },
        record: {
          from: { did: DONOR },
          to: { did: RECIPIENT },
          amount: "100",
          currency: "USD",
          createdAt: "2026-11-12T00:00:00Z",
        },
      },
    });
    mocks.apiCall.mockRejectedValueOnce(new Error("upstream 503"));
    const fallbackDetail = await getReceipt(recOnlyUri);
    expect(fallbackDetail?.provenance).toBe("recipient");
    expect(fallbackDetail?.confirmationStatus).toBe("unavailable");
    expect(fallbackDetail?.counterpartyUri).toBeNull();
    expect(mocks.missingData).toHaveBeenCalledTimes(1);
    expect(mocks.cacheLife).not.toHaveBeenCalledWith("public");

    // Counterparty confirmation query hits pagination cap -> propagates confirmationStatus: "capped" and caches normally.
    vi.clearAllMocks();
    mocks.readOrNull.mockResolvedValueOnce({
      receipt: {
        uri: recOnlyUri,
        cid: "bafyreconly",
        did: RECIPIENT,
        author: { did: RECIPIENT },
        record: {
          from: { did: DONOR },
          to: { did: RECIPIENT },
          amount: "100",
          currency: "USD",
          createdAt: "2026-11-12T00:00:00Z",
        },
      },
    });
    let page = 0;
    mocks.apiCall.mockImplementation(async () => ({
      receipts: [],
      cursor: `page-${++page}`,
    }));
    const cappedDetail = await getReceipt(recOnlyUri);
    expect(cappedDetail?.provenance).toBe("recipient");
    expect(cappedDetail?.confirmationStatus).toBe("capped");
    expect(cappedDetail?.counterpartyUri).toBeNull();
    expect(mocks.cacheLife).toHaveBeenCalledWith("public");
    expect(mocks.missingData).not.toHaveBeenCalled();
  });

  it("treats blank netAmount strings as absent instead of formatting $0.00", async () => {
    const uri = `at://${MAEARTH_DID}/org.hypercerts.funding.receipt/blank-net`;
    mocks.readOrNull.mockResolvedValueOnce({
      receipt: {
        uri,
        cid: "bafyblanknet",
        did: MAEARTH_DID,
        author: { did: MAEARTH_DID },
        record: {
          from: { did: DONOR },
          to: { did: RECIPIENT },
          amount: "250",
          currency: "USD",
          netAmount: "   ",
          createdAt: "2026-11-12T00:00:00Z",
        },
      },
    });
    const detail = await getReceipt(uri);
    expect(detail?.amount).toBe("$250.00");
    expect(detail?.netAmount).toBeNull();
  });
});
