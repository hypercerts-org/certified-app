import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ActorCard, FeedEvent, FeedRow, FeedTarget } from "../views";

const mocks = vi.hoisted(() => ({ withHandles: vi.fn() }));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ cacheLife: vi.fn(), cacheTag: vi.fn() }));
vi.mock("./actors", () => ({ actorCards: vi.fn() }));
vi.mock("./record-titles", () => ({ getRecordTitles: vi.fn() }));
vi.mock("./client", () => ({
  api: { call: vi.fn() },
  isCollectionView: vi.fn(),
  requestOptions: () => ({}),
  withHandles: mocks.withHandles,
}));

const { groupFeed, withFeedHandles } = await import("./profile-feed");

const actor = (n: number): ActorCard => ({
  did: `did:plc:actor${n}`,
  handle: null,
  displayName: `Actor ${n}`,
  description: null,
  avatarUrl: null,
  isOrganization: false,
});
const cards = new Map([1, 2, 3, 4, 5].map((n) => [`did:plc:actor${n}`, actor(n)]));
const day = (hour: number) => Date.UTC(2026, 11, 3, hour);
const badge = { title: "Reef Guardian", href: "/did:plc:org/badge/b1" };
const gift = (
  key: string,
  time: number,
  more: Partial<Extract<FeedEvent, { kind: "gift" }>>,
): FeedEvent => ({
  kind: "gift",
  key,
  time,
  direction: "received",
  value: null,
  currency: null,
  donor: null,
  counterpart: null,
  wallet: null,
  ...more,
});

beforeEach(() => {
  vi.clearAllMocks();
});

describe("groupFeed", () => {
  it("groups a day's events of one kind at the newest's place, naming the first three", () => {
    const events: FeedEvent[] = [
      ...[1, 2, 3, 4].map(
        (n): FeedEvent => ({
          kind: "awarded",
          key: `award${n}`,
          time: day(20 - n),
          badge,
          recipient: `did:plc:actor${n}`,
        }),
      ),
      { kind: "follower", key: "f1", time: day(15), actor: actor(5) },
      { kind: "follower", key: "f2", time: day(14), actor: actor(1) },
      {
        kind: "endorsed",
        key: "e1",
        time: day(13),
        subject: "did:plc:actor2",
        badge: "Endorsement",
        note: "First",
      },
      {
        kind: "endorsed",
        key: "e2",
        time: day(12),
        subject: "did:plc:unknown",
        badge: "Endorsement",
        note: "Second",
      },
      {
        kind: "endorsed",
        key: "e3",
        time: day(11),
        subject: "did:plc:actor3",
        badge: "Trusted Evaluator",
        note: "Alone",
      },
      { kind: "followedProject", key: "p1", time: day(10), project: badge },
      {
        kind: "awarded",
        key: "award-next-day",
        time: Date.UTC(2026, 11, 2, 9),
        badge,
        recipient: null,
      },
    ];

    expect(groupFeed(events, cards, new Map())).toEqual([
      {
        key: "award1",
        dateLabel: "3 Dec 2026",
        kind: "awarded",
        badge,
        count: 4,
        recipients: [actor(1), actor(2), actor(3)],
      },
      {
        key: "f1",
        dateLabel: "3 Dec 2026",
        kind: "followers",
        count: 2,
        actors: [actor(5), actor(1)],
      },
      {
        key: "e1",
        dateLabel: "3 Dec 2026",
        kind: "endorsed",
        subjects: [actor(2)],
        count: 2,
        badge: "Endorsement",
        // Two endorsements: neither's note stands for the row.
        note: null,
      },
      {
        key: "e3",
        dateLabel: "3 Dec 2026",
        kind: "endorsed",
        subjects: [actor(3)],
        count: 1,
        badge: "Trusted Evaluator",
        note: "Alone",
      },
      {
        key: "p1",
        dateLabel: "3 Dec 2026",
        kind: "projectsFollowed",
        count: 1,
        projects: [badge],
      },
      {
        key: "award-next-day",
        dateLabel: "2 Dec 2026",
        kind: "awarded",
        badge,
        count: 1,
        recipients: [],
      },
    ]);
  });

  it("adds up a day's gifts by currency and counts donors and targets once each", () => {
    const record: FeedTarget = {
      kind: "record",
      uri: "at://did:plc:org/org.hypercerts.collection/p1",
      title: "Mangroves",
      href: "/did:plc:org/project/p1",
      imageUrl: null,
    };
    const wallet: FeedTarget = { kind: "wallet", address: "0xabc", label: "0xabc", href: null };
    const events = [
      gift("g1", day(20), {
        direction: "given",
        value: 10,
        currency: "USD",
        donor: "did:plc:actor1",
        counterpart: "did:plc:actor2",
      }),
      gift("g2", day(19), {
        direction: "given",
        value: 5,
        currency: "USD",
        donor: "did:plc:actor1",
        counterpart: record.uri,
      }),
      gift("g3", day(18), {
        direction: "given",
        value: 20,
        currency: "EUR",
        donor: "anon wallet",
        counterpart: "did:plc:actor2",
      }),
      gift("g4", day(17), { direction: "given", value: 1, currency: "USDC", wallet }),
      gift("g5", day(16), { direction: "given", value: -500, currency: "USD" }),
      gift("g6", day(15), { direction: "given", value: 9999, currency: "BOGUS CURRENCY!" }),
    ];

    expect(groupFeed(events, cards, new Map([[record.uri, record]]))).toEqual([
      {
        key: "g1",
        dateLabel: "3 Dec 2026",
        kind: "gifts",
        direction: "given",
        count: 4,
        totals: [
          { currency: "EUR", amount: "€20.00" },
          { currency: "USD", amount: "$15.00" },
          { currency: "USDC", amount: "1 USDC" },
        ],
        donors: 2,
        targets: [{ kind: "account", actor: actor(2) }, record, wallet],
        targetCount: 3,
      },
    ]);
  });
});

describe("withFeedHandles", () => {
  it("puts the verified handle on every account a row names", async () => {
    mocks.withHandles.mockImplementation(async (all: ActorCard[]) =>
      all.map((card) => ({ ...card, handle: `${card.displayName.replace(" ", "")}.test` })),
    );
    const named = (n: number) => ({ ...actor(n), handle: `Actor${n}.test` });
    const rows: FeedRow[] = [
      {
        key: "e",
        dateLabel: null,
        kind: "endorsed",
        subjects: [actor(1)],
        count: 1,
        badge: null,
        note: null,
      },
      { key: "b", dateLabel: null, kind: "endorsedBy", issuer: actor(2), badge: null, note: null },
      { key: "a", dateLabel: null, kind: "awarded", badge, count: 1, recipients: [actor(3)] },
      { key: "f", dateLabel: null, kind: "following", count: 1, actors: [actor(4)] },
      {
        key: "g",
        dateLabel: null,
        kind: "gifts",
        direction: "received",
        count: 1,
        totals: [],
        donors: 1,
        targets: [{ kind: "account", actor: actor(5) }],
        targetCount: 1,
      },
      { key: "p", dateLabel: null, kind: "projectsFollowed", count: 1, projects: [badge] },
    ];

    const result = await withFeedHandles(rows);

    expect(mocks.withHandles).toHaveBeenCalledWith([1, 2, 3, 4, 5].map(actor));
    expect(result).toEqual([
      { ...rows[0], subjects: [named(1)] },
      { ...rows[1], issuer: named(2) },
      { ...rows[2], recipients: [named(3)] },
      { ...rows[3], actors: [named(4)] },
      { ...rows[4], targets: [{ kind: "account", actor: named(5) }] },
      rows[5],
    ]);
  });
});
