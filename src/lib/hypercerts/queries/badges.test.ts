import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ cacheLife: vi.fn(), cacheTag: vi.fn() }));
vi.mock("@/lib/identity", () => ({ getHandle: async () => null }));

const { api } = await import("./client");
const { getBadges, getMemberOf, getOwnMemberships } = await import("./badges");

// Memberships reach a profile only through getMemberOf, judged by
// membership-awards.ts, from the awards the account answered; what it hasn't
// answered only it is shown (getOwnMemberships). The badge lists leave them
// out, so an organization's listing never shows (or waits for an answer) in
// public as a badge.

const PERSON = "did:plc:person";
const ORG = "did:plc:org";
const ISSUER = "did:plc:issuer";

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
