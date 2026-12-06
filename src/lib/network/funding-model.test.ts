import { describe, expect, it } from "vitest";
import {
  aggregateByProject,
  buildFundingTimeline,
  classifyReceiptProvenance,
  type CompactFundingReceipt,
  computeFundingFlow,
  filterFundingReceipts,
  type NetworkFundingData,
  squarifyTreemap,
} from "./funding-model";

const PLATFORM_DID = "did:plc:maearth";
const FUNDER_DID = "did:plc:donor";
const RECIPIENT_DID = "did:plc:recipient";
const PROJ_A = "at://did:plc:recipient/org.hypercerts.collection/a";
const PROJ_B = "at://did:plc:recipient/org.hypercerts.collection/b";

const receipt = (overrides: Partial<CompactFundingReceipt>): CompactFundingReceipt => ({
  uri: "at://rec/1",
  recorderDid: PLATFORM_DID,
  provenance: "platform",
  fromKind: "account",
  fromKey: FUNDER_DID,
  toKind: "account",
  toKey: RECIPIENT_DID,
  forUri: PROJ_A,
  value: 250,
  currency: "USD",
  amount: "$250.00",
  date: "1 Dec 2026",
  stamp: "1 Dec",
  time: Date.UTC(2026, 11, 1),
  type: "Donation",
  network: null,
  txShort: null,
  txHref: null,
  notes: null,
  ...overrides,
});

const DATA: NetworkFundingData = {
  receipts: [
    receipt({ uri: "at://rec/1", value: 300, time: Date.UTC(2026, 11, 1) }),
    receipt({
      uri: "at://rec/2",
      recorderDid: FUNDER_DID,
      provenance: "funder",
      fromKind: "anonymous",
      fromKey: null,
      forUri: PROJ_B,
      value: 100,
      time: Date.UTC(2026, 11, 2),
    }),
    receipt({
      uri: "at://rec/3",
      value: 2,
      currency: "ETH",
      amount: "2 ETH",
      time: Date.UTC(2026, 11, 2),
    }),
  ],
  actors: {
    [PLATFORM_DID]: {
      did: PLATFORM_DID,
      handle: "ma.earth",
      displayName: "Ma Earth",
      avatarUrl: null,
      isOrganization: true,
    },
    [FUNDER_DID]: {
      did: FUNDER_DID,
      handle: "donor.one",
      displayName: "Donor",
      avatarUrl: null,
      isOrganization: false,
    },
    [RECIPIENT_DID]: {
      did: RECIPIENT_DID,
      handle: "reef.org",
      displayName: "Reef Org",
      avatarUrl: null,
      isOrganization: true,
    },
  },
  projects: {
    [PROJ_A]: { uri: PROJ_A, title: "Coral Reefs", href: "/reef/a", imageUrl: null },
    [PROJ_B]: { uri: PROJ_B, title: "Mangroves", href: "/reef/b", imageUrl: null },
  },
  topPlatforms: [{ did: PLATFORM_DID, count: 2 }],
  currencies: [
    { currency: "USD", total: 400, count: 2 },
    { currency: "ETH", total: 2, count: 1 },
  ],
  truncated: false,
};

describe("funding-model", () => {
  it("classifies provenance accurately across platform, funder, and recipient recorders", () => {
    expect(classifyReceiptProvenance(PLATFORM_DID, FUNDER_DID, RECIPIENT_DID)).toBe("platform");
    expect(classifyReceiptProvenance(FUNDER_DID, FUNDER_DID, RECIPIENT_DID)).toBe("funder");
    expect(classifyReceiptProvenance(RECIPIENT_DID, FUNDER_DID, RECIPIENT_DID)).toBe("recipient");
  });

  it("separates active currency while surfacing other currencies rather than dropping them silently", () => {
    const filtered = filterFundingReceipts(
      DATA,
      {
        roles: new Set(["platform", "funder", "recipient"]),
        platforms: new Set(),
        currency: "USD",
        range: "all",
        projectUri: null,
        actorDid: null,
        query: "",
      },
      Date.UTC(2026, 11, 5),
    );
    expect(filtered.inCurrency).toHaveLength(2);
    expect(filtered.otherCurrencies).toEqual([{ currency: "ETH", total: 2, count: 1 }]);
  });

  it("aggregates projects, preserves total area in squarified treemap, and conserves totals in flow & timeline", () => {
    const usdReceipts = DATA.receipts.filter((r) => r.currency === "USD");
    const aggs = aggregateByProject(usdReceipts, DATA.projects);
    expect(aggs.map((a) => [a.title, a.total])).toEqual([
      ["Coral Reefs", 300],
      ["Mangroves", 100],
    ]);

    const rects = squarifyTreemap(
      aggs.map((item) => ({ item, value: item.total })),
      100,
      100,
    );
    const totalArea = rects.reduce((sum, r) => sum + r.w * r.h, 0);
    expect(totalArea).toBeCloseTo(10_000, 4);

    const flow = computeFundingFlow(usdReceipts, DATA.actors, DATA.projects);
    expect(flow.total).toBe(400);
    expect(flow.nodes.filter((n) => n.col === 2).reduce((s, n) => s + n.total, 0)).toBe(400);

    const timeline = buildFundingTimeline(usdReceipts);
    expect(timeline.map((p) => [p.day, p.total, p.cumulative])).toEqual([
      ["2026-12-01", 300, 300],
      ["2026-12-02", 100, 400],
    ]);
  });
});
