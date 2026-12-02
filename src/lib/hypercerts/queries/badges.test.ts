import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ cacheLife: vi.fn(), cacheTag: vi.fn() }));
vi.mock("@/lib/identity", () => ({ getHandle: async () => null }));

const { api } = await import("./client");
const { getBadges, getMemberOf } = await import("./badges");

// Memberships reach a profile only through getMemberOf, judged by
// membership-awards.ts; the badge lists leave them out, so an organization's
// listing never shows (or waits for an answer) in public as a badge.

const PERSON = "did:plc:person";
const ORG = "did:plc:org";
const ISSUER = "did:plc:issuer";

function view(options: {
  repo: string;
  rkey: string;
  badgeType: string;
  response?: "accepted" | "rejected";
  note?: string;
}) {
  const uri = `at://${options.repo}/app.certified.badge.award/${options.rkey}`;
  const definition = `at://${options.repo}/app.certified.badge.definition/d-${options.rkey}`;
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

describe("getMemberOf", () => {
  it("asks for the account's membership awards and sorts them with the rules", async () => {
    call.mockResolvedValue({
      badgeAwards: [
        view({
          repo: ORG,
          rkey: "a1",
          badgeType: "membership",
          response: "accepted",
          note: "Treasurer",
        }),
        view({ repo: "did:plc:asking", rkey: "a2", badgeType: "membership" }),
        view({
          repo: "did:plc:declined",
          rkey: "a3",
          badgeType: "membership",
          response: "rejected",
        }),
      ],
    } as never);

    const { shown, pending, hidden } = await getMemberOf(PERSON);

    expect(call.mock.calls[0][1]).toMatchObject({
      subjects: [PERSON],
      badgeTypes: ["membership"],
    });
    expect(shown).toEqual([
      {
        awardUri: `at://${ORG}/app.certified.badge.award/a1`,
        badgeUri: `at://${ORG}/app.certified.badge.definition/d-a1`,
        organization: expect.objectContaining({
          did: ORG,
          displayName: `Name of ${ORG}`,
          isOrganization: true,
        }),
        role: "Treasurer",
      },
    ]);
    expect(pending.map((m) => m.organization.did)).toEqual(["did:plc:asking"]);
    expect(hidden.map((m) => m.organization.did)).toEqual(["did:plc:declined"]);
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
