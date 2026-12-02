import { app } from "@hypercerts-org/api";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ cacheLife: vi.fn(), cacheTag: vi.fn() }));
vi.mock("@/lib/identity", () => ({ getHandle: async () => null }));

const { api } = await import("./client");
const { getProfileFeed } = await import("./profile-feed");

// Whom an organization lists as a member stays between them until they
// accept: the organization's feed doesn't say it awarded the membership
// before then, nor once they hid it, and the member's feed leaves it to the
// Overview's own section.

const ORG = "did:plc:org";
const ISSUER = "did:plc:issuer";

function view(options: {
  repo: string;
  rkey: string;
  subject: string;
  badgeType: string;
  title: string;
  response?: "accepted" | "rejected";
  createdAt?: string;
}) {
  const uri = `at://${options.repo}/app.certified.badge.award/${options.rkey}`;
  const definition = `at://${options.repo}/app.certified.badge.definition/d-${options.rkey}`;
  return {
    uri,
    cid: "bafyaward",
    did: options.repo,
    indexedAt: null,
    author: { did: options.repo, profile: { record: {} }, organization: { record: {} } },
    record: {
      subject: { $type: "app.certified.defs#did", did: options.subject },
      badge: { uri: definition, cid: "bafydef" },
      createdAt: options.createdAt ?? "2026-06-01T00:00:00Z",
    },
    badge: {
      uri: definition,
      cid: "bafydef",
      did: options.repo,
      indexedAt: null,
      record: { title: options.title, badgeType: options.badgeType },
    },
    responseStatus: options.response ?? "unanswered",
    recipientResponse: options.response
      ? {
          uri: `at://${options.subject}/app.certified.badge.response/r-${options.rkey}`,
          cid: "bafyresponse",
          did: options.subject,
          indexedAt: null,
          record: {
            badgeAward: { uri, cid: "bafyaward" },
            response: options.response,
            createdAt: options.createdAt ?? "2026-06-02T00:00:00Z",
          },
        }
      : null,
  };
}

const call = vi.spyOn(api, "call");

/** The API with only these badge awards: by author, or to a subject. */
function serve(awards: { given?: unknown[]; received?: unknown[] }) {
  call.mockImplementation((async (method: unknown, params: Record<string, unknown>) => {
    if (method === app.certified.badge.listBadgeAwards) {
      return { badgeAwards: (params.authors ? awards.given : awards.received) ?? [] };
    }
    // Every other list is empty.
    return new Proxy(
      {},
      { get: (_, key) => (key === "cursor" || key === "then" ? undefined : []) },
    );
  }) as never);
}

beforeEach(() => {
  call.mockReset();
});

describe("getProfileFeed", () => {
  it("shows an organization awarding a membership only once the member accepted it", async () => {
    serve({
      given: [
        view({
          repo: ORG,
          rkey: "m1",
          subject: "did:plc:asked",
          badgeType: "membership",
          title: "Member",
        }),
        view({
          repo: ORG,
          rkey: "m2",
          subject: "did:plc:member",
          badgeType: "membership",
          title: "Member",
          response: "accepted",
        }),
        view({
          repo: ORG,
          rkey: "c1",
          subject: "did:plc:other",
          badgeType: "certification",
          title: "Certified",
        }),
      ],
    });

    const { items } = await getProfileFeed(ORG);

    const awarded = items.flatMap((row) =>
      row.kind === "awarded" ? [[row.badge.title, row.count]] : [],
    );
    expect(awarded.sort()).toEqual([
      ["Certified", 1],
      ["Member", 1],
    ]);
  });

  it("leaves out a membership its member accepted and then hid", async () => {
    const member = { repo: ORG, subject: "did:plc:member", badgeType: "membership" };
    serve({
      given: [
        view({ ...member, rkey: "m2", title: "Member", response: "accepted" }),
        view({
          ...member,
          rkey: "m3",
          title: "Board",
          response: "rejected",
          createdAt: "2026-07-01T00:00:00Z",
        }),
      ],
    });

    const { items } = await getProfileFeed(ORG);

    expect(items.filter((row) => row.kind === "awarded")).toEqual([]);
    expect(call).toHaveBeenCalledWith(
      app.certified.badge.listBadgeAwards,
      expect.objectContaining({ subjects: ["did:plc:member"], authors: [ORG] }),
      expect.anything(),
    );
  });

  it("leaves a member's accepted memberships out of its badges: the Overview shows them", async () => {
    const PERSON = "did:plc:person";
    serve({
      received: [
        view({
          repo: ORG,
          rkey: "m1",
          subject: PERSON,
          badgeType: "membership",
          title: "Member",
          response: "accepted",
        }),
        view({
          repo: ISSUER,
          rkey: "c1",
          subject: PERSON,
          badgeType: "certification",
          title: "Certified",
          response: "accepted",
        }),
      ],
    });

    const { items } = await getProfileFeed(PERSON);

    expect(items.flatMap((row) => (row.kind === "badge" ? [row.badge.title] : []))).toEqual([
      "Certified",
    ]);
  });
});
