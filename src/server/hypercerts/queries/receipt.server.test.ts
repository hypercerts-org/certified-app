import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Did } from "@/lib/records/identifiers";
import type { ActorCard } from "@/server/hypercerts/views";
import { MAEARTH_DID } from "../views";

const mocks = vi.hoisted(() => ({
  apiCall: vi.fn(),
  fetchOrNull: vi.fn(),
  cacheLife: vi.fn(),
  getActorCardsByDid: vi.fn(async () => new Map()),
  withHandles: vi.fn(async <T>(cards: T[]) => cards),
  getRecordTitles: vi.fn(async () => new Map()),
}));

vi.mock("next/cache", () => ({ cacheLife: mocks.cacheLife, cacheTag: vi.fn() }));
vi.mock("./actors", () => ({ getActorCardsByDid: mocks.getActorCardsByDid }));
vi.mock("./record-titles", () => ({ getRecordTitles: mocks.getRecordTitles }));
vi.mock("./client", () => ({
  api: { call: mocks.apiCall },
  getRequestOptions: () => ({}),
  fetchOrNull: mocks.fetchOrNull,
  withHandles: mocks.withHandles,
}));

import { getReceipt } from "./receipt";

const RECIPIENT = "did:plc:recipient111111111111111" as const;
const DONOR = "did:plc:donor111111111111111111111" as const;
const ATTACKER = "did:plc:attacker1111111111111111" as const;

const receiptView = (
  did: Did,
  rkey: string,
  record: Record<string, unknown>,
  cid = "bafyreicid1",
) => ({
  uri: `at://${did}/org.hypercerts.funding.receipt/${rkey}` as const,
  cid,
  did,
  author: { did },
  record: {
    from: { did: DONOR },
    to: { did: RECIPIENT },
    amount: "100",
    currency: "USD",
    createdAt: "2026-11-12T00:00:00Z",
    ...record,
  },
});

beforeEach(() => {
  vi.clearAllMocks();
});

describe("getReceipt", () => {
  it("returns null, cached briefly, when the receipt is not found", async () => {
    mocks.fetchOrNull.mockResolvedValueOnce(null);

    const receipt = await getReceipt(`at://${MAEARTH_DID}/org.hypercerts.funding.receipt/missing`);
    expect(receipt).toBeNull();
    expect(mocks.cacheLife).toHaveBeenCalledWith("brief");
  });

  it("hydrates a platform-recorded receipt with parties, target, rail, net amount, and via without counterparty lookups", async () => {
    const projectUri = `at://${RECIPIENT}/org.hypercerts.collection/p1` as const;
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

    mocks.fetchOrNull.mockResolvedValueOnce({
      receipt: {
        ...receiptView(MAEARTH_DID, "3rec1", {
          via: { value: "Open Collective" },
          for: { uri: projectUri, cid: "bafyreiproj" },
          type: "donation",
          amount: "250",
          netAmount: "242.50",
          netCurrency: "USD",
          paymentRail: "bank_transfer",
          paymentNetwork: "celo",
          transactionId: txHash,
          notes: "For watershed restoration",
          occurredAt: "2026-11-10T10:00:00Z",
          createdAt: "2026-11-10T10:01:00Z",
        }),
        author: { did: MAEARTH_DID, handle: "maearth.com" },
      },
    });
    mocks.getActorCardsByDid.mockResolvedValueOnce(
      new Map<string, ActorCard>([
        [DONOR, donorCard],
        [RECIPIENT, recipientCard],
      ]),
    );
    mocks.getRecordTitles.mockResolvedValueOnce(
      new Map([[projectUri, { title: "Watershed Project", href: `/${RECIPIENT}/project/p1` }]]),
    );

    const receipt = await getReceipt(`at://${MAEARTH_DID}/org.hypercerts.funding.receipt/3rec1`);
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

  it("upgrades a recipient-recorded receipt to both-sides when a matching sender receipt exists", async () => {
    const recipient = receiptView(
      RECIPIENT,
      "rec-both",
      {
        amount: "500",
        netAmount: "500",
        netCurrency: "USD",
        paymentRail: "custom_rail",
      },
      "bafyrec",
    );
    const sender = receiptView(
      DONOR,
      "don-both",
      { amount: "500", createdAt: "2026-11-12T00:02:00Z" },
      "bafydon",
    );

    mocks.fetchOrNull.mockResolvedValueOnce({ receipt: recipient });
    mocks.apiCall.mockResolvedValueOnce({ receipts: [sender] });

    const detail = await getReceipt(recipient.uri);
    expect(detail?.provenance).toBe("both");
    expect(detail?.counterpartyUri).toBe(sender.uri);
    expect(detail?.netAmount).toBeNull();
    expect(detail?.paymentRail).toBe("Custom rail");
  });

  it("upgrades a sender-recorded receipt to both-sides across paginated counterparty lookups", async () => {
    const sender = receiptView(
      DONOR,
      "don-both",
      { amount: "500", createdAt: "2026-11-12T00:02:00Z" },
      "bafydon",
    );
    const recipient = receiptView(RECIPIENT, "rec-both", { amount: "500" }, "bafyrec");

    mocks.fetchOrNull.mockResolvedValueOnce({ receipt: sender });
    mocks.apiCall
      .mockResolvedValueOnce({ receipts: [], cursor: "page-2" })
      .mockResolvedValueOnce({ receipts: [recipient], cursor: undefined });

    const detail = await getReceipt(sender.uri);
    expect(detail?.provenance).toBe("both");
    expect(detail?.counterpartyUri).toBe(recipient.uri);
    expect(mocks.apiCall).toHaveBeenCalledTimes(2);
    expect(mocks.apiCall.mock.calls[0]?.[1]).toMatchObject({
      to: [RECIPIENT],
      from: [DONOR],
      authors: [RECIPIENT],
    });
    expect(mocks.apiCall.mock.calls[1]?.[1]).toMatchObject({ cursor: "page-2" });
  });

  it("classifies third-party receipts as other without issuing counterparty queries", async () => {
    const thirdParty = receiptView(ATTACKER, "other-1", {}, "bafyother");
    mocks.fetchOrNull.mockResolvedValueOnce({ receipt: thirdParty });

    const detail = await getReceipt(thirdParty.uri);
    expect(detail?.provenance).toBe("other");
    expect(mocks.apiCall).not.toHaveBeenCalled();
  });

  it("marks confirmation unavailable and downgrades cacheLife to brief when counterparty lookup fails", async () => {
    const recipientOnly = receiptView(RECIPIENT, "rec-only", {}, "bafyreconly");
    mocks.fetchOrNull.mockResolvedValueOnce({ receipt: recipientOnly });
    mocks.apiCall.mockRejectedValueOnce(new Error("upstream 503"));

    const detail = await getReceipt(recipientOnly.uri);
    expect(detail?.provenance).toBe("recipient");
    expect(detail?.confirmationStatus).toBe("unavailable");
    expect(detail?.counterpartyUri).toBeNull();
    expect(mocks.cacheLife).toHaveBeenCalledWith("brief");
    expect(mocks.cacheLife).not.toHaveBeenCalledWith("public");
  });

  it("marks confirmation capped and keeps public cacheLife when counterparty pagination hits its limit", async () => {
    const recipientOnly = receiptView(RECIPIENT, "rec-only", {}, "bafyreconly");
    mocks.fetchOrNull.mockResolvedValueOnce({ receipt: recipientOnly });
    let page = 0;
    mocks.apiCall.mockImplementation(async () => ({
      receipts: [],
      cursor: `page-${++page}`,
    }));

    const detail = await getReceipt(recipientOnly.uri);
    expect(detail?.provenance).toBe("recipient");
    expect(detail?.confirmationStatus).toBe("capped");
    expect(detail?.counterpartyUri).toBeNull();
    expect(mocks.cacheLife).toHaveBeenCalledWith("public");
    expect(mocks.cacheLife).not.toHaveBeenCalledWith("brief");
  });

  it("treats blank netAmount strings as absent instead of formatting $0.00", async () => {
    const blankNet = receiptView(
      MAEARTH_DID,
      "blank-net",
      { amount: "250", netAmount: "   " },
      "bafyblanknet",
    );
    mocks.fetchOrNull.mockResolvedValueOnce({ receipt: blankNet });

    const detail = await getReceipt(blankNet.uri);
    expect(detail?.amount).toBe("$250.00");
    expect(detail?.netAmount).toBeNull();
  });
});
