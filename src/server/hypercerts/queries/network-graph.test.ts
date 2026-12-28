import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  apiCall: vi.fn(),
  fetchOrNull: vi.fn(),
  getBlueskyProfiles: vi.fn(async () => []),
  resolveHandleFresh: vi.fn(async () => null),
  readTrustedEvaluatorDidsFromPds: vi.fn(async (): Promise<string[]> => []),
  cacheLife: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ cacheLife: mocks.cacheLife, cacheTag: vi.fn() }));
vi.mock("@/server/external/bluesky", () => ({ getBlueskyProfiles: mocks.getBlueskyProfiles }));
vi.mock("@/server/external/identity", () => ({ resolveHandleFresh: mocks.resolveHandleFresh }));
vi.mock("@/server/external/views-service", () => ({
  TRUSTED_EVALUATORS_URI: "at://did:plc:trustedowner111111111111/org.hypercerts.collection/evals",
  readTrustedEvaluatorDidsFromPds: mocks.readTrustedEvaluatorDidsFromPds,
}));
vi.mock("./client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./client")>();
  return {
    ...actual,
    api: { call: mocks.apiCall },
    requestOptions: () => ({}),
    fetchOrNull: mocks.fetchOrNull,
  };
});

const { getNetworkGraphData } = await import("./network-graph");

const TRUSTED = "did:plc:trusted11111111111111111";
const SPAMMER = "did:plc:spammer11111111111111111";
const LEGIT = "did:plc:legit1111111111111111111";
const TARGET = "did:plc:target111111111111111111";

function awardView(issuer: string, id: string, subjectDid: string) {
  return {
    uri: `at://${issuer}/app.certified.badge.award/${id}`,
    author: { did: issuer, profile: { record: { displayName: issuer } } },
    responseStatus: "accepted",
    record: {
      subject: {
        $type: "com.atproto.repo.strongRef",
        uri: `at://${subjectDid}/app.certified.actor.profile/self`,
      },
      createdAt: "2026-11-01T00:00:00Z",
    },
    badge: {
      uri: `at://${issuer}/app.certified.badge.definition/b1`,
      record: { title: "Award", badgeType: "award" },
    },
  };
}

describe("getNetworkGraphData award flooding resistance (F32 / #342)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.fetchOrNull.mockResolvedValue({
      collection: {
        record: {
          items: [{ itemIdentifier: { uri: `at://${TRUSTED}/app.certified.actor.profile/self` } }],
        },
      },
    });
  });

  it("caps flooding issuers while paging and prioritizes trusted evaluators so legitimate awards are not displaced", async () => {
    // Spammer floods 55 pages of 100 awards (5,500 awards > old 50-page window)
    // before a legitimate issuer appears on page 56.
    mocks.apiCall.mockImplementation(async (_method: unknown, params: Record<string, unknown>) => {
      if (Array.isArray(params.actors)) return { actors: [] };
      const kinds = (params.badgeTypes as string[] | undefined) ?? [];
      if (kinds[0] !== "award") return { badgeAwards: [], cursor: undefined };

      // Priority query scoped to trusted evaluators returns trusted award directly.
      if (Array.isArray(params.authors)) {
        return {
          badgeAwards: [awardView(TRUSTED, "trusted-1", TARGET)],
          cursor: undefined,
        };
      }

      const pageIndex = params.cursor ? Number(params.cursor) : 0;
      if (pageIndex < 55) {
        return {
          badgeAwards: Array.from({ length: 100 }, (_, i) =>
            awardView(SPAMMER, `spam-${pageIndex}-${i}`, TARGET),
          ),
          cursor: String(pageIndex + 1),
        };
      }
      return {
        badgeAwards: [awardView(LEGIT, "legit-after-flood", TARGET)],
        cursor: undefined,
      };
    });

    const data = await getNetworkGraphData();
    const spammerEdges = data.edges.filter((edge) => edge.issuerDid === SPAMMER);
    const legitEdges = data.edges.filter((edge) => edge.issuerDid === LEGIT);
    const trustedEdges = data.edges.filter((edge) => edge.issuerDid === TRUSTED);

    expect(spammerEdges).toHaveLength(500);
    expect(legitEdges).toHaveLength(1);
    expect(trustedEdges).toHaveLength(1);
    expect(data.truncatedKinds).toEqual([]);
  });

  it("excludes unlisted organizations and their edges from the network graph", async () => {
    const UNLISTED = "did:plc:unlisted1111111111111111";
    mocks.apiCall.mockImplementation(async (_method: unknown, params: Record<string, unknown>) => {
      if (Array.isArray(params.actors)) {
        return {
          actors: [
            {
              did: UNLISTED,
              profile: { record: { displayName: "Secret Org" } },
              organization: { record: { visibility: "unlisted" } },
            },
            {
              did: TARGET,
              profile: { record: { displayName: "Public Org" } },
              organization: { record: { visibility: "public" } },
            },
          ],
        };
      }
      const kinds = (params.badgeTypes as string[] | undefined) ?? [];
      if (kinds[0] !== "endorsement") return { badgeAwards: [], cursor: undefined };
      if (Array.isArray(params.authors)) return { badgeAwards: [], cursor: undefined };
      return {
        badgeAwards: [
          awardView(TRUSTED, "e-unlisted", UNLISTED),
          awardView(UNLISTED, "e-from-unlisted", TARGET),
          awardView(TRUSTED, "e-public", TARGET),
        ],
        cursor: undefined,
      };
    });

    const data = await getNetworkGraphData();
    expect(data.nodes.map((n) => n.did)).not.toContain(UNLISTED);
    expect(data.edges.map((e) => e.uri)).toEqual([
      `at://${TRUSTED}/app.certified.badge.award/e-public`,
    ]);
  });

  it("throws when getActors fails so degraded names and unlisted visibility are never cached for hours", async () => {
    mocks.apiCall.mockImplementation(async (_method: unknown, params: Record<string, unknown>) => {
      if (Array.isArray(params.actors)) throw new Error("API 503");
      const kinds = (params.badgeTypes as string[] | undefined) ?? [];
      if (kinds[0] !== "endorsement") return { badgeAwards: [], cursor: undefined };
      if (Array.isArray(params.authors)) return { badgeAwards: [], cursor: undefined };
      return {
        badgeAwards: [awardView(TRUSTED, "e-1", TARGET)],
        cursor: undefined,
      };
    });

    await expect(getNetworkGraphData()).rejects.toThrow("API 503");
  });

  // getActors takes the DIDs in its URL: one issuer awarding many made-up long
  // ones would otherwise fail the whole graph, for everyone.
  it("leaves out awards to DIDs that are too long, as they are in a URL", async () => {
    const tooLong = `did:web:${"a".repeat(250)}`;
    const tooLongEncoded = `did:web:example.com${":".repeat(200)}a`;
    const asked: string[] = [];
    mocks.apiCall.mockImplementation(async (_method: unknown, params: Record<string, unknown>) => {
      if (Array.isArray(params.actors)) {
        asked.push(...params.actors);
        return { actors: [] };
      }
      const kinds = (params.badgeTypes as string[] | undefined) ?? [];
      if (kinds[0] !== "endorsement" || params.authors) return { badgeAwards: [] };
      return {
        badgeAwards: [
          awardView(LEGIT, "e-1", TARGET),
          awardView(SPAMMER, "e-2", tooLong),
          awardView(SPAMMER, "e-3", tooLongEncoded),
        ],
      };
    });

    const data = await getNetworkGraphData();
    expect(data.edges.map((edge) => edge.subjectDid)).toEqual([TARGET]);
    expect(asked.sort()).toEqual([LEGIT, TARGET, TRUSTED].sort());
  });

  // The list isn't in the index, so it always comes from one account's PDS.
  it("still shows the graph when the trusted evaluators' PDS is down, and asks again within minutes", async () => {
    mocks.apiCall.mockImplementation(async (_method: unknown, params: Record<string, unknown>) => {
      if (Array.isArray(params.actors)) return { actors: [] };
      const kinds = (params.badgeTypes as string[] | undefined) ?? [];
      if (kinds[0] !== "endorsement") return { badgeAwards: [], cursor: undefined };
      return { badgeAwards: [awardView(LEGIT, "e-1", TARGET)], cursor: undefined };
    });

    mocks.fetchOrNull.mockResolvedValue(null);
    mocks.readTrustedEvaluatorDidsFromPds.mockRejectedValueOnce(new Error("PDS down"));
    const data = await getNetworkGraphData();
    expect(data.edges).toHaveLength(1);
    expect(data.trustedDids).toEqual([]);
    expect(mocks.readTrustedEvaluatorDidsFromPds).toHaveBeenCalledWith({ strict: true });
    expect(mocks.cacheLife).toHaveBeenCalledExactlyOnceWith("minutes");

    mocks.cacheLife.mockClear();
    mocks.readTrustedEvaluatorDidsFromPds.mockResolvedValueOnce([TRUSTED]);
    expect((await getNetworkGraphData()).trustedDids).toEqual([TRUSTED]);
    expect(mocks.cacheLife).toHaveBeenCalledExactlyOnceWith("hours");
  });
});
