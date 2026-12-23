import { describe, expect, it } from "vitest";
import { buildTreemapProjects, computeFundingFlow, squarifyTreemap } from "./funding-layout";
import {
  aggregateAccounts,
  aggregateByProject,
  decodeFundingDataset,
  filterFundingReceipts,
  isActiveFilterTruncated,
  isDefaultConfirmSelection,
  summarizeReceipts,
} from "./funding-model";
import { buildFundingTimeline, formatReceiptDate } from "./funding-timeline";
import {
  DEFAULT_CONFIRM_ROLES,
  type NetworkFundingDataset,
  type ProjectFundingAggregate,
} from "./funding-types";

const MAEARTH = "did:plc:7ffezlhobzihdt3nbazysgvr";
const DONOR = "did:plc:donor111";
const RECIPIENT = "did:plc:recip111";
const SPAMMER = "did:plc:spam999";
const PROJ_A = "at://did:plc:recip111/org.hypercerts.collection/projA";
const PROJ_B = "at://did:plc:recip111/org.hypercerts.collection/projB";

const DATASET: NetworkFundingDataset = {
  actors: [
    [MAEARTH, "maearth.org", "Ma Earth", null, 1],
    [DONOR, "donor.example", "Alice Donor", null, 0],
    [RECIPIENT, "reef.org", "Reef Restore", null, 1],
    [SPAMMER],
  ],
  projects: [
    [PROJ_A, "Coral Reefs", `/${RECIPIENT}/project/projA`, null],
    [PROJ_B, "Mangroves", `/${RECIPIENT}/project/projB`, null],
  ],
  partyTexts: ["0x1234567890abcdef1234567890abcdef12345678", "Longmont Community Foundation"],
  currencies: ["USD", "ETH"],
  platforms: [{ actorIdx: 0, label: "Ma Earth" }],
  receipts: [
    // Verified platform receipt ($300 USD -> Coral Reefs)
    ["r1", 0, 0, 1, 1, 1, 2, 0, 300, 0, Math.floor(Date.UTC(2026, 10, 1) / 1000)],
    // Both-sides confirmed ($100 USD -> Mangroves)
    ["r2", 2, 1, 0, -1, 1, 2, 1, 100, 0, Math.floor(Date.UTC(2026, 10, 2) / 1000)],
    // Unverified sender-only bulk spam ($1,000,000 USD -> text org name)
    ["r3", 3, 2, 1, 3, 2, 1, -1, 1_000_000, 0, Math.floor(Date.UTC(2026, 10, 3) / 1000)],
    // Verified platform receipt in ETH (2 ETH -> Coral Reefs)
    ["r4", 0, 0, 2, 0, 1, 2, 0, 2, 1, Math.floor(Date.UTC(2026, 10, 4) / 1000)],
  ],
  unlistedTokenCount: 1,
  inKindCount: 2,
  platformTruncated: false,
  communityTruncated: true,
  counterpartyTruncated: false,
  partialError: false,
};

describe("funding-model", () => {
  it("excludes unverified one-sided spam from default selection while keeping platform and both-sides receipts", () => {
    const decoded = decodeFundingDataset(DATASET);
    const roles = new Set(DEFAULT_CONFIRM_ROLES);
    expect(isDefaultConfirmSelection(roles, new Set())).toBe(true);

    const filtered = filterFundingReceipts(
      decoded,
      {
        roles,
        platforms: new Set(),
        currency: "USD",
        range: "all",
        projectUri: null,
        actorKey: null,
        query: "",
      },
      Math.floor(Date.UTC(2026, 11, 1) / 1000),
    );

    const summary = summarizeReceipts(filtered.inCurrency);
    expect(summary.total).toBe(400);
    expect(summary.gifts).toBe(2);
    expect(filtered.otherCurrencies).toEqual([{ currency: "ETH", total: 2, count: 1 }]);
    expect(filtered.roleCounts.sender).toBe(1);
    expect(filtered.platformCounts[MAEARTH]).toBe(1);
  });

  it("shortens EVM wallet addresses in account rankings but preserves full organization names", () => {
    const decoded = decodeFundingDataset(DATASET);
    const filtered = filterFundingReceipts(
      decoded,
      {
        roles: new Set(["platform", "both", "sender"]),
        platforms: new Set(),
        currency: "USD",
        range: "all",
        projectUri: null,
        actorKey: null,
        query: "",
      },
      Math.floor(Date.UTC(2026, 11, 1) / 1000),
    );
    const recipients = aggregateAccounts(filtered.inCurrency, decoded.actorByDid, "to");
    expect(recipients.find((r) => r.key === "Longmont Community Foundation")?.label).toBe(
      "Longmont Community Foundation",
    );
    expect(recipients.find((r) => r.key === RECIPIENT)?.isOrganization).toBe(true);

    const ethFiltered = filterFundingReceipts(
      decoded,
      {
        roles: new Set(["platform"]),
        platforms: new Set(),
        currency: "ETH",
        range: "all",
        projectUri: null,
        actorKey: null,
        query: "",
      },
      Math.floor(Date.UTC(2026, 11, 1) / 1000),
    );
    const ethFunders = aggregateAccounts(ethFiltered.inCurrency, decoded.actorByDid, "from");
    expect(ethFunders[0]?.label).toBe("0x1234…5678");
  });

  it("marks truncation only when the active provenance filter includes a truncated track", () => {
    const decoded = decodeFundingDataset(DATASET);
    expect(isActiveFilterTruncated(decoded, new Set(["platform", "both"]))).toBe(false);
    expect(isActiveFilterTruncated(decoded, new Set(["platform", "sender"]))).toBe(true);

    const decodedCounterparty = decodeFundingDataset({
      ...DATASET,
      communityTruncated: false,
      counterpartyTruncated: true,
    });
    expect(isActiveFilterTruncated(decodedCounterparty, new Set(["platform"]))).toBe(false);
    expect(isActiveFilterTruncated(decodedCounterparty, new Set(["platform", "both"]))).toBe(true);
    expect(isActiveFilterTruncated(decoded, new Set(["both"]))).toBe(false);
  });

  it("ignores out-of-range crafted timestamps (year >= 10000) without throwing", () => {
    const decoded = decodeFundingDataset({
      ...DATASET,
      receipts: [
        ["ok", 0, 0, 1, 1, 1, 2, 0, 50, 0, Math.floor(Date.UTC(2026, 5, 1) / 1000)],
        // Year 10000 (+010000-01-01T00:00:00Z) would break ISO slice/Intl.DateTimeFormat if unguarded
        ["crafted", 0, 0, 1, 1, 1, 2, 0, 999, 0, 253_402_300_800],
      ],
    });
    const series = buildFundingTimeline(decoded.receipts, "all");
    expect(series.points).toHaveLength(1);
    expect(series.points[0]?.total).toBe(50);
    expect(formatReceiptDate(253_402_300_800, true)).toBe("–");
  });

  it("auto-bins timelines by span (day vs month), fills intermediate calendar months, and includes years across multi-year spans", () => {
    const decoded = decodeFundingDataset({
      ...DATASET,
      receipts: [
        ["a", 0, 0, 1, 1, 1, 2, 0, 50, 0, Math.floor(Date.UTC(2024, 0, 10) / 1000)],
        ["b", 0, 0, 1, 1, 1, 2, 0, 150, 0, Math.floor(Date.UTC(2026, 5, 15) / 1000)],
      ],
    });
    const series = buildFundingTimeline(decoded.receipts, "all");
    expect(series.granularity).toBe("month");
    expect(series.points).toHaveLength(30);
    expect(series.points[0]).toMatchObject({ key: "2024-01", total: 50, cumulative: 50 });
    expect(series.points[1]).toMatchObject({ key: "2024-02", total: 0, cumulative: 50 });
    expect(series.points[series.points.length - 1]).toMatchObject({
      key: "2026-06",
      total: 150,
      cumulative: 200,
    });
    expect(series.points[0]?.label).toContain("2024");
  });

  it("conserves totals in treemap, top-24 cap, and currency-aware Sankey flows", () => {
    const decoded = decodeFundingDataset(DATASET);
    const verifiedUsd = decoded.receipts.filter(
      (r) => r.currency === "USD" && (r.provenance === "platform" || r.provenance === "both"),
    );
    const aggs = aggregateByProject(verifiedUsd, decoded.projects);
    const rects = squarifyTreemap(
      aggs.map((item) => ({ item, value: item.total })),
      100,
      100,
    );
    const area = rects.reduce((s, r) => s + r.w * r.h, 0);
    expect(area).toBeCloseTo(10_000, 4);

    const many: ProjectFundingAggregate[] = Array.from({ length: 30 }, (_, i) => ({
      uri: `at://did:plc:x/org.hypercerts.collection/${i}`,
      title: `Project ${i}`,
      href: "#",
      imageUrl: null,
      total: 100 - i,
      gifts: 1,
      namedDonors: 1,
      anonymousGifts: 0,
      sparkline: [],
    }));
    const cappedProjects = buildTreemapProjects(many);
    expect(cappedProjects).toHaveLength(24);
    expect(cappedProjects[0]?.total).toBe(100);

    const flow = computeFundingFlow(verifiedUsd, decoded, "USD");
    expect(flow.total).toBe(400);
    expect(flow.nodes.filter((n) => n.col === 2).reduce((s, n) => s + n.total, 0)).toBe(400);

    const ethOnly = decoded.receipts.filter((r) => r.currency === "ETH");
    const ethFlow = computeFundingFlow(ethOnly, decoded, "ETH");
    expect(ethFlow.nodes.find((n) => n.col === 0)?.label).toContain("ETH");
  });
});
