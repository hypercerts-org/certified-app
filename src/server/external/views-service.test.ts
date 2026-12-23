import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const mocks = {
  getHandle: vi.fn<(did: string) => Promise<string | null>>(),
  getList: vi.fn(),
  getActorCards: vi.fn(),
  actorCards: vi.fn(),
  resolveRecordTitles: vi.fn(),
  resolvePublicRecord: vi.fn(),
  logError: vi.fn(),
};

vi.mock("next/cache", () => ({ cacheLife: vi.fn(), cacheTag: vi.fn() }));
vi.mock("@/server/external/identity", () => ({ getHandle: (did: string) => mocks.getHandle(did) }));
vi.mock("@/server/hypercerts/queries", () => ({
  getList: (...args: unknown[]) => mocks.getList(...args),
  getActorCards: (...args: unknown[]) => mocks.getActorCards(...args),
  actorCards: (...args: unknown[]) => mocks.actorCards(...args),
  resolveRecordTitles: (...args: unknown[]) => mocks.resolveRecordTitles(...args),
}));
vi.mock("@/server/hypercerts/write/repo-reads", () => ({
  resolvePublicRecord: (...args: unknown[]) => mocks.resolvePublicRecord(...args),
}));
vi.mock("@/server/telemetry/log", () => ({
  logError: (...args: unknown[]) => mocks.logError(...args),
}));

const {
  FeedServiceError,
  getNetworkFeed,
  getTrustedEvaluatorDids,
  getTrustedEvaluators,
  HYPERCERTS_FEED_ID,
  TRUSTED_EVALUATORS_URI,
} = await import("./views-service");

const VIEWER = "did:plc:viewer111111111111111111";
const AUTHOR = "did:plc:author222222222222222222";
const SUBJECT = "did:plc:subject33333333333333333";
const EVALUATOR = "did:plc:eval4444444444444444444444";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getHandle.mockImplementation(async (did) =>
    did === AUTHOR ? "author.certified.one" : null,
  );
  mocks.resolveRecordTitles.mockResolvedValue(new Map());
  mocks.actorCards.mockResolvedValue(new Map());
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("getNetworkFeed", () => {
  it("posts the hypercertsFeed request, maps known content views, tolerates unknown kinds, and enriches handles and target titles", async () => {
    const targetUri = `at://${AUTHOR}/org.hypercerts.claim.activity/act1`;
    mocks.resolveRecordTitles.mockResolvedValueOnce(
      new Map([[targetUri, { title: "Tree Planting", href: `/${AUTHOR}/activity/act1` }]]),
    );

    const requests: { url: string; body: unknown }[] = [];
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      requests.push({
        url: String(input),
        body: init?.body ? JSON.parse(String(init.body)) : null,
      });
      return Response.json({
        feed: [
          {
            subject: `at://${AUTHOR}/org.hypercerts.claim.activity/act1`,
            view: {
              $type: "org.hypercerts.feed.defs#hypercertsFeedView",
              kind: "cert.create",
              actor: { did: AUTHOR, displayName: "Forest Org" },
              content: {
                $type: "org.hypercerts.feed.defs#activityView",
                title: "Tree Planting",
                shortDescription: "Planted 1000 native trees",
                locationCount: 2,
                createdAt: "2026-07-01T10:00:00.000Z",
              },
            },
          },
          {
            subject: `at://${AUTHOR}/org.hypercerts.context.attachment/upd1`,
            view: {
              $type: "org.hypercerts.feed.defs#hypercertsFeedView",
              kind: "update.create",
              actor: { did: AUTHOR, displayName: "Forest Org" },
              content: {
                $type: "org.hypercerts.feed.defs#updateView",
                title: "Month 1 report",
                shortDescription: "90% survival rate",
                image: {
                  $type: "org.hypercerts.defs#smallBlob",
                  blob: {
                    $type: "blob",
                    ref: { $link: "bafkreihdwdcefgh4dqkjv67uzcmw7ojee6xedzdetojuzjevtenxquvyku" },
                    mimeType: "image/jpeg",
                    size: 100,
                  },
                },
                target: { uri: targetUri, cid: "bafycid" },
                createdAt: "2026-07-02T10:00:00.000Z",
              },
            },
          },
          {
            subject: `at://${AUTHOR}/app.certified.badge.award/aw1`,
            view: {
              $type: "org.hypercerts.feed.defs#hypercertsFeedView",
              kind: "endorsement.award",
              actor: { did: AUTHOR, displayName: "Forest Org" },
              content: {
                $type: "org.hypercerts.feed.defs#endorsementView",
                subject: { did: SUBJECT, displayName: "River Steward" },
                createdAt: "2026-07-03T10:00:00.000Z",
              },
            },
          },
          {
            subject: `at://${AUTHOR}/org.hypercerts.future.record/fut1`,
            view: {
              $type: "org.hypercerts.feed.defs#hypercertsFeedView",
              kind: "future.event",
              actor: { did: AUTHOR, displayName: "Forest Org" },
              content: { $type: "org.hypercerts.feed.defs#futureView" },
            },
          },
        ],
        cursor: "next-cursor-token",
      });
    });

    const page = await getNetworkFeed({
      viewerDid: VIEWER,
      trustedEvaluators: [EVALUATOR],
      organizationQuality: { allowed: ["high-quality"], includeUnrated: false },
      kinds: ["cert.create", "update.create", "endorsement.award"],
      limit: 20,
    });

    expect(requests).toHaveLength(1);
    expect(requests[0].url).toContain("/xrpc/org.hypercerts.feed.getFeed");
    expect(requests[0].body).toEqual({
      feedId: HYPERCERTS_FEED_ID,
      params: {
        $type: "org.hypercerts.feed.defs#hypercertsFeedParams",
        viewerDid: VIEWER,
        trustedEvaluators: [EVALUATOR],
        organizationQuality: { allowed: ["high-quality"], includeUnrated: false },
        kinds: ["cert.create", "update.create", "endorsement.award"],
      },
      limit: 20,
    });

    expect(page.cursor).toBe("next-cursor-token");
    expect(page.items).toHaveLength(4);
    expect(page.items[0]).toMatchObject({
      kind: "cert.create",
      title: "Tree Planting",
      meta: "2 locations",
      actor: { did: AUTHOR, handle: "author.certified.one", displayName: "Forest Org" },
    });
    expect(page.items[1]).toMatchObject({
      kind: "update.create",
      title: "Month 1 report",
      target: { title: "Tree Planting", href: `/${AUTHOR}/activity/act1` },
    });
    expect(page.items[1].kind === "update.create" && page.items[1].imageUrl).toContain(
      "bafkreihdwdcefgh4dqkjv67uzcmw7ojee6xedzdetojuzjevtenxquvyku",
    );
    expect(page.items[2]).toMatchObject({
      kind: "endorsement.award",
      subject: { did: SUBJECT, displayName: "River Steward" },
    });
    expect(page.items[3]).toMatchObject({
      kind: "unknown",
      rawKind: "future.event",
    });
  });

  it("marks organizations as such, with the API's name and avatar, and keeps the view's own summary for accounts the API doesn't know", async () => {
    mocks.actorCards.mockResolvedValueOnce(
      new Map([
        [
          SUBJECT,
          {
            did: SUBJECT,
            handle: null,
            displayName: "River Stewards Collective",
            description: null,
            avatarUrl: "https://cdn.example/river.jpg",
            isOrganization: true,
          },
        ],
      ]),
    );
    mocks.getHandle.mockImplementation(async (did) =>
      did === SUBJECT ? "river.certified.one" : null,
    );
    vi.stubGlobal("fetch", async () =>
      Response.json({
        feed: [
          {
            subject: `at://${AUTHOR}/app.certified.badge.award/aw1`,
            view: {
              $type: "org.hypercerts.feed.defs#hypercertsFeedView",
              kind: "endorsement.award",
              actor: { did: AUTHOR, displayName: "Forest Org" },
              content: {
                subject: { did: SUBJECT, displayName: "River Steward" },
                createdAt: "2026-07-03T10:00:00.000Z",
              },
            },
          },
        ],
      }),
    );

    const page = await getNetworkFeed({ viewerDid: VIEWER });
    expect(mocks.actorCards).toHaveBeenCalledWith([AUTHOR, SUBJECT], false);
    expect(page.items[0]).toMatchObject({
      kind: "endorsement.award",
      actor: { did: AUTHOR, displayName: "Forest Org", isOrganization: false },
      subject: {
        did: SUBJECT,
        handle: "river.certified.one",
        displayName: "River Stewards Collective",
        avatarUrl: "https://cdn.example/river.jpg",
        isOrganization: true,
      },
    });
  });

  it("keeps the view's name and avatar for an account the API knows without them", async () => {
    mocks.actorCards.mockResolvedValueOnce(
      new Map([
        [
          AUTHOR,
          {
            did: AUTHOR,
            handle: null,
            displayName: AUTHOR,
            description: null,
            avatarUrl: null,
            isOrganization: true,
          },
        ],
      ]),
    );
    vi.stubGlobal("fetch", async () =>
      Response.json({
        feed: [
          {
            subject: `at://${AUTHOR}/app.certified.badge.award/aw1`,
            view: {
              $type: "org.hypercerts.feed.defs#hypercertsFeedView",
              kind: "endorsement.award",
              actor: {
                did: AUTHOR,
                displayName: "Forest Org",
                avatar: { $type: "org.hypercerts.defs#uri", uri: "https://cdn.example/forest.jpg" },
              },
              content: {
                subject: { did: SUBJECT, displayName: "River Steward" },
                createdAt: "2026-07-03T10:00:00.000Z",
              },
            },
          },
        ],
      }),
    );

    const page = await getNetworkFeed({ viewerDid: VIEWER });
    const actor = page.items[0]?.actor;
    expect(actor).toMatchObject({ did: AUTHOR, displayName: "Forest Org", isOrganization: true });
    expect(actor?.avatarUrl).toBe("https://cdn.example/forest.jpg");
  });

  it("throws FeedServiceError with code and status on non-OK upstream response", async () => {
    vi.stubGlobal("fetch", async () =>
      Response.json({ error: "InvalidCursor", message: "Cursor expired" }, { status: 400 }),
    );
    await expect(getNetworkFeed({ viewerDid: VIEWER })).rejects.toMatchObject({
      name: "FeedServiceError",
      status: 400,
      code: "InvalidCursor",
      message: "Cursor expired",
    });
    await expect(getNetworkFeed({ viewerDid: VIEWER })).rejects.toBeInstanceOf(FeedServiceError);
  });
});

describe("getTrustedEvaluators", () => {
  it("resolves deduplicated evaluator DIDs from the curated accounts list", async () => {
    mocks.getList.mockResolvedValueOnce({
      itemUris: [
        `at://${EVALUATOR}/app.certified.actor.profile/self`,
        `at://${EVALUATOR}/app.certified.actor.profile/self`,
        `at://${AUTHOR}/app.bsky.actor.profile/self`,
      ],
    });
    mocks.getActorCards.mockResolvedValueOnce([
      {
        did: EVALUATOR,
        displayName: "Evaluator",
        handle: null,
        description: null,
        avatarUrl: null,
        isOrganization: true,
      },
      {
        did: AUTHOR,
        displayName: "Author",
        handle: null,
        description: null,
        avatarUrl: null,
        isOrganization: false,
      },
    ]);

    const evaluators = await getTrustedEvaluators();
    expect(mocks.getActorCards).toHaveBeenCalledWith([EVALUATOR, AUTHOR]);
    expect(mocks.resolvePublicRecord).not.toHaveBeenCalled();
    expect(evaluators).toHaveLength(2);
  });

  it("falls back to the owner's PDS when the curated list is missing from the indexer", async () => {
    mocks.getList.mockResolvedValueOnce(null);
    mocks.resolvePublicRecord.mockResolvedValueOnce({
      uri: TRUSTED_EVALUATORS_URI,
      cid: "bafypds",
      value: {
        $type: "org.hypercerts.collection",
        type: "list:accounts",
        title: "Trusted evaluators",
        items: [
          { itemIdentifier: { uri: `at://${EVALUATOR}/app.certified.actor.profile/self` } },
          { itemIdentifier: { uri: `at://${EVALUATOR}/app.certified.actor.profile/self` } },
          { itemIdentifier: { uri: `at://${AUTHOR}/app.bsky.actor.profile/self` } },
          { itemIdentifier: { uri: "at://not-a-did/app.certified.actor.profile/self" } },
        ],
      },
    });

    const dids = await getTrustedEvaluatorDids();
    expect(mocks.resolvePublicRecord).toHaveBeenCalledWith(TRUSTED_EVALUATORS_URI);
    expect(dids).toEqual([EVALUATOR, AUTHOR]);
  });

  it("ignores non-account-list records on PDS fallback", async () => {
    mocks.getList.mockResolvedValueOnce(null);
    mocks.resolvePublicRecord.mockResolvedValueOnce({
      uri: TRUSTED_EVALUATORS_URI,
      cid: "bafyother",
      value: {
        $type: "org.hypercerts.collection",
        type: "project",
        items: [{ itemIdentifier: { uri: `at://${EVALUATOR}/org.hypercerts.claim.activity/a1` } }],
      },
    });

    expect(await getTrustedEvaluatorDids()).toEqual([]);
  });
});
