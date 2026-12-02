import { app } from "@hypercerts-org/api";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ cacheLife: vi.fn(), cacheTag: vi.fn() }));
vi.mock("@/lib/identity", () => ({ getHandle: async () => null }));
vi.mock("./actors", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./actors")>()),
  // Every account has a card: what a holders list leaves out, its rules did.
  actorCards: async (dids: string[]) =>
    new Map(
      dids.map((did) => [
        did,
        { did, handle: null, displayName: did, description: null, avatarUrl: null },
      ]),
    ),
}));

const { api } = await import("./client");
const {
  getBadgeHolderCount,
  getBadges,
  getIssuedBadges,
  getMemberOf,
  getOwnMemberships,
  listBadgeHolders,
} = await import("./badges");

// Memberships reach a profile only through getMemberOf, judged by
// membership-awards.ts, from the awards the account answered; what it hasn't
// answered only it is shown (getOwnMemberships). The badge lists leave them
// out, so an organization's listing never shows (or waits for an answer) in
// public as a badge.

const PERSON = "did:plc:person";
const ORG = "did:plc:org";
const ISSUER = "did:plc:issuer";
const PROJECT = `at://${ORG}/org.hypercerts.collection/p1`;

function view(options: {
  repo: string;
  rkey: string;
  badgeType: string;
  response?: "accepted" | "rejected";
  note?: string;
  /** Where its definition lives: the award's own repository unless said. */
  definitionRepo?: string;
}) {
  const uri = `at://${options.repo}/app.certified.badge.award/${options.rkey}`;
  const definition = `at://${options.definitionRepo ?? options.repo}/app.certified.badge.definition/d-${options.rkey}`;
  return {
    uri,
    cid: "bafyaward",
    did: options.repo,
    indexedAt: null,
    author: {
      did: options.repo,
      profile: { record: { displayName: `Name of ${options.repo}` } },
      organization: { record: {} },
    },
    record: {
      subject: { $type: "app.certified.defs#did", did: PERSON },
      badge: { uri: definition, cid: "bafydef" },
      note: options.note,
      createdAt: "2026-06-01T00:00:00Z",
    },
    badge: {
      uri: definition,
      cid: "bafydef",
      did: options.repo,
      indexedAt: null,
      record: {
        title: "Member",
        badgeType: options.badgeType,
        allowedIssuers: [{ $type: "app.certified.defs#did", did: options.repo }],
      },
    },
    responseStatus: options.response ?? "unanswered",
    recipientResponse: options.response
      ? {
          uri: `at://${PERSON}/app.certified.badge.response/r-${options.rkey}`,
          cid: "bafyresponse",
          did: PERSON,
          indexedAt: null,
          record: {
            badgeAward: { uri, cid: "bafyaward" },
            response: options.response,
            createdAt: "2026-06-02T00:00:00Z",
          },
        }
      : null,
  };
}

const call = vi.spyOn(api, "call");

beforeEach(() => {
  call.mockReset();
});

type View = ReturnType<typeof view>;

/** The API over these awards: those with the responses asked for, a hundred a page. */
function serve(awards: View[]) {
  call.mockImplementation((async (
    _method: unknown,
    params: { responses: string[]; cursor?: string },
  ) => {
    const matching = awards.filter((award) => params.responses.includes(award.responseStatus));
    const start = Number(params.cursor ?? 0);
    return {
      badgeAwards: matching.slice(start, start + 100),
      cursor: start + 100 < matching.length ? String(start + 100) : undefined,
    };
  }) as never);
}

const treasurer = view({
  repo: ORG,
  rkey: "a1",
  badgeType: "membership",
  response: "accepted",
  note: "Treasurer",
});
const asking = view({ repo: "did:plc:asking", rkey: "a2", badgeType: "membership" });
const declined = view({
  repo: "did:plc:declined",
  rkey: "a3",
  badgeType: "membership",
  response: "rejected",
});
/** Awards anyone could write about the account: not self-issued, never answered. */
const spam = (n: number) =>
  Array.from({ length: n }, (_, i) =>
    view({ repo: "did:plc:spammer", rkey: `s${i}`, badgeType: "membership", definitionRepo: ORG }),
  );

describe("getMemberOf", () => {
  it("shows the organizations whose listing the account accepted, from its answered awards only", async () => {
    serve([treasurer, asking, declined]);

    const { shown, more } = await getMemberOf(PERSON);

    expect(shown).toEqual([
      {
        awardUri: treasurer.uri,
        badgeUri: `at://${ORG}/app.certified.badge.definition/d-a1`,
        organization: expect.objectContaining({
          did: ORG,
          displayName: `Name of ${ORG}`,
          isOrganization: true,
        }),
        role: "Treasurer",
      },
    ]);
    expect(more).toBe(false);
    for (const [, params] of call.mock.calls) {
      expect(params).toMatchObject({
        subjects: [PERSON],
        badgeTypes: ["membership"],
        responses: ["accepted", "rejected"],
      });
    }
  });

  it("isn't crowded out by hundreds of awards the account never answered", async () => {
    serve([...spam(301), treasurer]);
    const { shown } = await getMemberOf(PERSON);
    expect(shown.map((m) => m.awardUri)).toEqual([treasurer.uri]);
  });
});

describe("getOwnMemberships", () => {
  it("gives the account what waits for its answer and what it hid", async () => {
    serve([treasurer, asking, declined]);

    const { pending, hidden, more } = await getOwnMemberships(PERSON);

    expect(pending.map((m) => m.organization.did)).toEqual(["did:plc:asking"]);
    expect(hidden.map((m) => m.organization.did)).toEqual(["did:plc:declined"]);
    expect(more).toBe(false);
  });

  it("says when there were more awards than it read", async () => {
    serve([...spam(301), asking]);
    expect((await getOwnMemberships(PERSON)).more).toBe(true);
  });
});

describe("getBadges", () => {
  it("leaves memberships out of the account's badges, accepted or awaiting", async () => {
    call.mockImplementation((async (_method: unknown, params: { responses: string[] }) => ({
      badgeAwards: params.responses.includes("accepted")
        ? [
            view({ repo: ORG, rkey: "m1", badgeType: "membership", response: "accepted" }),
            view({ repo: ISSUER, rkey: "c1", badgeType: "certification", response: "accepted" }),
          ]
        : [view({ repo: ORG, rkey: "m2", badgeType: "membership" })],
    })) as never);

    const { accepted, awaiting } = await getBadges(PERSON);

    expect(accepted.map((badge) => badge.issuer.did)).toEqual([ISSUER]);
    expect(awaiting).toEqual([]);
  });
});

// A membership's holders, its count among the organization's badges and the
// organization's feed list an account only as its own profile shows the
// organization (shownMembers): its latest answer accepted, the award current.

/** A definition of ORG's: a membership unless said, with allowedIssuers only when given. */
const DEFINITION = `at://${ORG}/app.certified.badge.definition/3aaaaaaaaaaaa`;

/** ORG's award of DEFINITION to `account`, answered as said a day later. */
function given(options: {
  rkey: string;
  day: string;
  response: "accepted" | "rejected";
  account?: string;
  validUntil?: string;
  subject?: unknown;
  definition?: string;
}) {
  const uri = `at://${ORG}/app.certified.badge.award/${options.rkey}`;
  const definition = options.definition ?? DEFINITION;
  const account = options.account ?? PERSON;
  return {
    uri,
    cid: `bafy${options.rkey}`,
    did: ORG,
    indexedAt: null,
    author: { did: ORG, organization: { record: {} } },
    record: {
      subject: options.subject ?? { $type: "app.certified.defs#did", did: account },
      badge: { uri: definition, cid: "bafydef" },
      createdAt: `2026-${options.day}T00:00:00Z`,
      ...(options.validUntil && { validUntil: options.validUntil }),
    },
    badge: {
      uri: definition,
      cid: "bafydef",
      did: ORG,
      indexedAt: null,
      record: { title: "Member", badgeType: "membership" },
    },
    responseStatus: options.response,
    recipientResponse: {
      uri: `at://${account}/app.certified.badge.response/r-${options.rkey}`,
      cid: "bafyresponse",
      did: account,
      indexedAt: null,
      record: {
        badgeAward: { uri, cid: `bafy${options.rkey}` },
        response: options.response,
        createdAt: `2026-${options.day}T12:00:00Z`,
      },
    },
  };
}
type Given = ReturnType<typeof given>;

/** The definitions ORG lists: DEFINITION, and one more with an empty allowedIssuers. */
const definitions = [{ rkey: "3aaaaaaaaaaaa" }, { rkey: "closed", allowedIssuers: [] }].map(
  ({ rkey, allowedIssuers }) => ({
    uri: `at://${ORG}/app.certified.badge.definition/${rkey}`,
    cid: "bafydef",
    did: ORG,
    indexedAt: null,
    author: { did: ORG, organization: { record: {} } },
    record: {
      title: `Member ${rkey}`,
      badgeType: "membership",
      ...(allowedIssuers && { allowedIssuers }),
      createdAt: "2026-01-01T00:00:00Z",
    },
  }),
);

/** The API over these awards, filtering as asked, newest first, `limit` a page. */
function serveAwards(awards: Given[]) {
  call.mockImplementation((async (
    method: unknown,
    params: Record<string, string[] | undefined>,
  ) => {
    if (method === app.certified.badge.listBadgeDefinitions) {
      return { badgeDefinitions: definitions };
    }
    const subject = (award: Given) => (award.record.subject as { did?: string }).did ?? "";
    const matching = awards
      .filter(
        (award) =>
          (!params.responses || params.responses.includes(award.responseStatus)) &&
          (!params.authors || params.authors.includes(award.author.did)) &&
          (!params.subjects || params.subjects.includes(subject(award))) &&
          (!params.badgeUris || params.badgeUris.includes(award.record.badge.uri)),
      )
      .sort((a, b) => b.record.createdAt.localeCompare(a.record.createdAt));
    const start = Number(params.cursor ?? 0);
    const size = Number(params.limit ?? 25);
    return {
      badgeAwards: matching.slice(start, start + size),
      cursor: start + size < matching.length ? String(start + size) : undefined,
      totalCount: matching.length,
    };
  }) as never);
}

const membership = { uri: DEFINITION, membership: true };
const holderUris = async (cursor?: string) =>
  (await listBadgeHolders(membership, "accepted", cursor)).items.map((holder) => holder.uri);

describe("a membership's holders", () => {
  it("leaves out an account that hid the organization, as its profile does", async () => {
    const a1 = given({ rkey: "a1", day: "06-01", response: "accepted" });
    const a2 = given({ rkey: "a2", day: "07-01", response: "rejected" });
    serveAwards([a1, a2]);

    expect((await getMemberOf(PERSON)).shown).toEqual([]);
    expect(await listBadgeHolders(membership, "accepted")).toEqual({
      items: [],
      cursor: null,
      total: 0,
    });
    expect(await getBadgeHolderCount(membership, "accepted")).toBe(0);
  });

  it("leaves out an ended membership", async () => {
    serveAwards([
      given({ rkey: "e1", day: "01-01", response: "accepted", validUntil: "2026-06-01T00:00:00Z" }),
    ]);
    expect(await listBadgeHolders(membership, "accepted")).toMatchObject({ items: [], total: 0 });
  });

  it("lists each account once, with its newest accepted award, and counts what it lists", async () => {
    const older = given({ rkey: "o1", day: "05-01", response: "accepted" });
    const newer = given({ rkey: "o2", day: "06-01", response: "accepted" });
    const aboutRecord = given({
      rkey: "p1",
      day: "06-01",
      response: "accepted",
      subject: { uri: PROJECT, cid: "bafyproject" },
    });
    serveAwards([older, newer, aboutRecord]);

    const holders = await listBadgeHolders(membership, "accepted");
    expect(holders.items.map((holder) => holder.uri)).toEqual([newer.uri]);
    expect(holders.total).toBe(1);
    expect(await getBadgeHolderCount(membership, "accepted")).toBe(1);
    const { badges } = await getIssuedBadges(ORG);
    expect(badges.find((badge) => badge.uri === DEFINITION)?.holders).toBe(1);
  });

  it("lists those who hold this definition, not another of the organization's", async () => {
    const own = given({ rkey: "a1", day: "06-01", response: "accepted" });
    const board = given({
      rkey: "b1",
      day: "07-01",
      response: "accepted",
      account: "did:plc:board",
      definition: `at://${ORG}/app.certified.badge.definition/board`,
    });
    serveAwards([own, board]);
    expect(await holderUris()).toEqual([own.uri]);
  });

  it("reads only the organization's awards when the definition names no issuers", async () => {
    serveAwards([given({ rkey: "a1", day: "06-01", response: "accepted" })]);
    expect(await holderUris()).toEqual([`at://${ORG}/app.certified.badge.award/a1`]);
    for (const [, params] of call.mock.calls) {
      expect(params).toMatchObject({ authors: [ORG], responses: ["accepted", "rejected"] });
    }
  });

  it("never lists a stranger's award, though its subject accepted it", async () => {
    const own = given({ rkey: "a1", day: "06-01", response: "accepted" });
    const stranger = {
      ...given({ rkey: "x1", day: "07-01", response: "accepted", account: "did:plc:other" }),
      uri: "at://did:plc:stranger/app.certified.badge.award/x1",
      did: "did:plc:stranger",
      author: { did: "did:plc:stranger", organization: { record: {} } },
    };
    // An API that ignores what it was asked to filter: the rules still hold.
    call.mockImplementation((async () => ({ badgeAwards: [stranger, own] })) as never);
    expect(await holderUris()).toEqual([own.uri]);
    const named = { ...membership, allowedIssuers: ["did:plc:stranger", ORG] };
    expect((await listBadgeHolders(named, "accepted")).items.map((h) => h.uri)).toEqual([own.uri]);
  });

  it("lists no one when its allowedIssuers is empty, or leaves the organization out", async () => {
    serveAwards([given({ rkey: "a1", day: "06-01", response: "accepted" })]);
    for (const allowedIssuers of [[], ["did:plc:stranger"]]) {
      const query = { ...membership, allowedIssuers };
      expect(await listBadgeHolders(query, "accepted")).toEqual({
        items: [],
        cursor: null,
        total: 0,
      });
      expect(await getBadgeHolderCount(query, "accepted")).toBe(0);
    }
    expect(call).not.toHaveBeenCalled();
  });

  it("never lists or counts whom it awaits", async () => {
    serveAwards([given({ rkey: "a1", day: "06-01", response: "accepted" })]);
    expect(await listBadgeHolders(membership, "unanswered")).toMatchObject({ items: [], total: 0 });
    expect(await getBadgeHolderCount(membership, "unanswered")).toBe(0);
    expect(call).not.toHaveBeenCalled();
  });

  it("pages through its holders, and refuses a cursor it didn't give", async () => {
    const members = Array.from({ length: 31 }, (_, i) =>
      given({
        rkey: `m${String(i).padStart(2, "0")}`,
        day: `06-${String((i % 28) + 1).padStart(2, "0")}`,
        response: "accepted",
        account: `did:plc:member${i}`,
      }),
    );
    serveAwards(members);

    const first = await listBadgeHolders(membership, "accepted");
    expect(first).toMatchObject({ cursor: "30", total: 31 });
    expect(first.items).toHaveLength(30);
    const second = await listBadgeHolders(membership, "accepted", "30");
    expect(second).toMatchObject({ cursor: null, total: 31 });
    const all = [...first.items, ...second.items].map((holder) => holder.uri);
    expect(new Set(all).size).toBe(31);
    for (const cursor of ["abc", "1.5", "-1"]) {
      expect(await listBadgeHolders(membership, "accepted", cursor)).toMatchObject({ items: [] });
    }
  });
});

describe("another badge's holders", () => {
  const badge = { uri: `at://${ISSUER}/app.certified.badge.definition/c1`, membership: false };
  const awards = [
    view({ repo: ISSUER, rkey: "c1", badgeType: "certification", response: "accepted" }),
    view({ repo: "did:plc:anyone", rkey: "c2", badgeType: "certification", response: "accepted" }),
  ];

  it("lists anyone's awards without allowedIssuers", async () => {
    call.mockImplementation((async () => ({ badgeAwards: awards, totalCount: 2 })) as never);
    expect((await listBadgeHolders(badge, "accepted")).items).toHaveLength(2);
    expect(call.mock.calls[0][1]).not.toHaveProperty("authors");
  });

  it("lists only those its allowedIssuers names", async () => {
    call.mockImplementation((async () => ({ badgeAwards: awards, totalCount: 2 })) as never);
    const named = await listBadgeHolders({ ...badge, allowedIssuers: [ISSUER] }, "accepted");
    expect(named.items.map((holder) => holder.uri)).toEqual([awards[0].uri]);
    expect(call.mock.calls[0][1]).toMatchObject({ authors: [ISSUER] });
  });

  // Unlike a membership's, which names no one (hypercerts-lexicon#287).
  it("reads an empty allowedIssuers as anyone", async () => {
    call.mockImplementation((async () => ({ badgeAwards: awards, totalCount: 2 })) as never);
    const empty = { ...badge, allowedIssuers: [] };
    expect((await listBadgeHolders(empty, "accepted")).items).toHaveLength(2);
    expect(await getBadgeHolderCount(empty, "accepted")).toBe(2);
    for (const [, params] of call.mock.calls) expect(params).not.toHaveProperty("authors");
  });
});

describe("an organization's issued badges", () => {
  it("counts a membership's holders as its page lists them, and none for an empty list", async () => {
    serveAwards([
      given({ rkey: "a1", day: "06-01", response: "accepted" }),
      given({ rkey: "a2", day: "07-01", response: "accepted" }),
      given({ rkey: "b1", day: "06-01", response: "accepted", account: "did:plc:hid" }),
      given({ rkey: "b2", day: "07-01", response: "rejected", account: "did:plc:hid" }),
    ]);

    const { badges } = await getIssuedBadges(ORG);

    expect(Object.fromEntries(badges.map((badge) => [badge.rkey, badge.holders]))).toEqual({
      "3aaaaaaaaaaaa": 1,
      closed: 0,
    });
  });
});
