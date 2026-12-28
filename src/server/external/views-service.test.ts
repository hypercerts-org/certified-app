import { cacheLife, cacheTag } from "next/cache";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  commentsBatchQuery,
  queryKeys,
  reactionsBatchQuery,
  toEventBatchData,
  toFeedBatchData,
} from "@/lib/query-keys";
import { groupNetworkFeed } from "@/lib/records/feed-grouping";
import { tags } from "@/server/hypercerts/cache";

vi.mock("server-only", () => ({}));

const mocks = {
  getHandle: vi.fn<(did: string) => Promise<string | null>>(),
  getList: vi.fn(),
  getActorCards: vi.fn(),
  getRecordTitles: vi.fn(),
  readPublicRecord: vi.fn(),
  logError: vi.fn(),
};

vi.mock("next/cache", () => ({ cacheLife: vi.fn(), cacheTag: vi.fn() }));
vi.mock("@/server/external/identity", () => ({ getHandle: (did: string) => mocks.getHandle(did) }));
vi.mock("@/server/hypercerts/queries", () => ({
  getList: (...args: unknown[]) => mocks.getList(...args),
  getActorCards: (...args: unknown[]) => mocks.getActorCards(...args),
  getRecordTitles: (...args: unknown[]) => mocks.getRecordTitles(...args),
}));
vi.mock("@/server/hypercerts/write/repo-reads", () => ({
  readPublicRecord: (...args: unknown[]) => mocks.readPublicRecord(...args),
}));
vi.mock("@/server/telemetry/log", () => ({
  logError: (...args: unknown[]) => mocks.logError(...args),
}));

const {
  callView,
  FeedServiceError,
  getNetworkFeed,
  getTrustedEvaluatorDids,
  getTrustedEvaluators,
  HYPERCERTS_FEED_ID,
  readTrustedEvaluatorDidsFromPds,
  TRUSTED_EVALUATORS_URI,
} = await import("./views-service");

const VIEWER = "did:plc:viewer111111111111111111";
const AUTHOR = "did:plc:author222222222222222222";
const SUBJECT = "did:plc:subject33333333333333333";
const SUBJECT_TWO = "did:plc:subject44444444444444444";
const EVALUATOR = "did:plc:eval4444444444444444444444";

const IMG_CID = "bafkreihdwdcefgh4dqkjv67uzcmw7ojee6xedzdetojuzjevtenxquvyku";
const OTHER_CID = "bafkreibm6jg3ux5yhk3w75qz5h25g5w3pqv7p7q4m6yqj6w4g7t4k6yqjq";

const CERT_URI = `at://${AUTHOR}/org.hypercerts.claim.activity/act1`;
const COLLECTION_URI = `at://${AUTHOR}/org.hypercerts.collection/col1`;
const PROJECT_URI = `at://${AUTHOR}/org.hypercerts.collection/proj1`;
const UPDATE_URI = `at://${AUTHOR}/org.hypercerts.context.attachment/upd1`;
const EVALUATION_URI = `at://${AUTHOR}/org.hypercerts.context.evaluation/ev1`;
const MEASUREMENT_URI = `at://${AUTHOR}/org.hypercerts.context.measurement/me1`;
const ENDORSEMENT_URI = `at://${AUTHOR}/app.certified.badge.award/aw1`;
const FUTURE_URI = `at://${AUTHOR}/org.hypercerts.future.record/fut1`;

const accountRef = (did: string) => ({ $type: "org.hypercerts.view.defs#accountRef", did });

const recordRef = (uri: string, cid?: string) => ({
  $type: "org.hypercerts.view.defs#recordRef",
  uri,
  ...(cid ? { cid } : {}),
});

const imageBlobRef = (cid: string) => ({
  $type: "blob",
  ref: { $link: cid },
  mimeType: "image/jpeg",
  size: 100,
});

const itemView = (fields: Record<string, unknown>) => ({
  $type: "org.hypercerts.view.defs#itemView",
  ...fields,
});

const groupView = (fields: Record<string, unknown>) => ({
  $type: "org.hypercerts.view.defs#groupView",
  ...fields,
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getHandle.mockImplementation(async (did) =>
    did === AUTHOR ? "author.certified.one" : null,
  );
  mocks.getRecordTitles.mockResolvedValue(new Map());
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("typed Views procedures", () => {
  it("sends a public account scope directly, without cookies or feed options", async () => {
    const body = { actors: [AUTHOR, SUBJECT] };
    const result = { accounts: [{ did: AUTHOR }, { did: SUBJECT }] };
    const fetch = vi.fn(async (_url: URL, _init: RequestInit) => Response.json(result));
    vi.stubGlobal("fetch", fetch);
    await expect(callView("getAccountStats", body)).resolves.toEqual(result);
    expect(fetch).toHaveBeenCalledOnce();
    const [url, init] = fetch.mock.calls[0];
    expect(url.pathname).toBe("/xrpc/org.hypercerts.view.getAccountStats");
    expect(init).toMatchObject({
      method: "POST",
      cache: "no-store",
      redirect: "error",
      body: JSON.stringify(body),
    });
    expect(init.headers).toEqual({
      "content-type": "application/json",
      accept: "application/json",
    });
  });

  it("surfaces an invalid portfolio cursor without retrying or returning empty projects", async () => {
    const fetch = vi.fn(async () => Response.json({ error: "InvalidCursor" }, { status: 400 }));
    vi.stubGlobal("fetch", fetch);
    await expect(
      callView("getPortfolio", { actors: [AUTHOR], trustedRecorders: [], cursor: "old" }),
    ).rejects.toMatchObject({ status: 400, code: "InvalidCursor" });
    expect(fetch).toHaveBeenCalledOnce();
  });
});

describe("public events through Views", () => {
  const sortAt = "2026-12-01T10:00:00Z";
  const update = itemView({
    kind: "update",
    uri: UPDATE_URI,
    actor: accountRef(AUTHOR),
    subject: recordRef(PROJECT_URI),
    sortAt,
  });
  const records = [
    {
      uri: UPDATE_URI,
      title: "Kelp garden",
      contentType: "update",
      subjects: [PROJECT_URI],
      createdAt: sortAt,
    },
    { uri: PROJECT_URI, title: "Restoration" },
  ];
  const engagement = {
    uri: UPDATE_URI,
    viewerDid: VIEWER,
    likeCount: 3,
    repostCount: 0,
    replyCount: 1,
    viewerLike: null,
    viewerRepost: null,
  };
  const definition = `at://${SUBJECT}/app.certified.badge.definition/sea`;
  const platform = "did:plc:7ffezlhobzihdt3nbazysgvr";
  const receipt = `at://${platform}/org.hypercerts.funding.receipt/gift`;
  const event = (kind: string, uri: string, subject?: unknown, context?: string) =>
    itemView({
      kind,
      uri,
      actor: accountRef(uri.split("/")[2]),
      sortAt,
      subject,
      context: context ? recordRef(context) : undefined,
    });

  it("preserves service order and separate same-title events, even beside an incomplete follow", async () => {
    const { getProfileFeed } = await import("@/server/hypercerts/queries/event-pages");
    const follow = `at://${AUTHOR}/app.certified.graph.follow/one`;
    const inbound = `at://${SUBJECT}/app.certified.graph.follow/two`;
    vi.stubGlobal("fetch", async () =>
      Response.json({
        feed: [
          event("project", PROJECT_URI),
          event("following", follow),
          event("activity", CERT_URI),
          event(
            "project-follow",
            `at://${AUTHOR}/app.certified.graph.entityFollow/three`,
            recordRef(PROJECT_URI),
          ),
          groupView({
            kind: "follower",
            sortAt,
            count: 5,
            actors: [{ ref: accountRef(SUBJECT) }, { ref: accountRef(VIEWER) }],
            subjects: [{ ref: accountRef(AUTHOR) }],
            summary: { uri: inbound },
          }),
        ],
        records: [
          { uri: PROJECT_URI, title: "Reef", activityUris: [CERT_URI] },
          { uri: CERT_URI, title: "Reef" },
        ],
      }),
    );
    expect((await getProfileFeed(AUTHOR)).items).toMatchObject([
      { kind: "project", project: { title: "Reef" } },
      { kind: "following", count: 1, actors: [] },
      { kind: "activity", activity: { title: "Reef" } },
      { kind: "projectsFollowed", projects: [{ title: "Reef" }] },
      { kind: "followers", count: 5, actors: [{ did: SUBJECT }, { did: VIEWER }] },
    ]);
  });

  it("keeps badge owners, recipients, issuers and endorsement notes distinct", async () => {
    const { getProfileFeed } = await import("@/server/hypercerts/queries/event-pages");
    const incoming = `at://${VIEWER}/app.certified.badge.award/incoming`;
    const endorsement = `${definition}2`;
    vi.stubGlobal("fetch", async () =>
      Response.json({
        feed: [
          event("endorsed", ENDORSEMENT_URI, accountRef(SUBJECT), endorsement),
          event("endorsed-by", incoming, accountRef(AUTHOR), endorsement),
          event("badge", `${incoming}2`, accountRef(AUTHOR), definition),
          event("awarded", `${ENDORSEMENT_URI}2`, accountRef(VIEWER), definition),
        ],
        records: [
          { uri: definition, title: "Steward" },
          { uri: endorsement, title: "Community" },
          { uri: ENDORSEMENT_URI, note: "Great work" },
          { uri: incoming, note: "Thank you" },
        ],
      }),
    );
    expect((await getProfileFeed(AUTHOR)).items).toMatchObject([
      { kind: "endorsed", subjects: [{ did: SUBJECT }], note: "Great work", badge: "Community" },
      { kind: "endorsedBy", issuer: { did: VIEWER }, note: "Thank you" },
      {
        kind: "badge",
        badge: { title: "Steward", ownerDid: SUBJECT, issuer: { did: VIEWER }, status: "accepted" },
      },
      {
        kind: "awarded",
        recipients: [{ kind: "account", actor: { did: VIEWER } }],
        badge: { title: "Steward" },
      },
    ]);
  });

  it("links a project award and keeps mixed recipients in Views order with the full count", async () => {
    const { getProfileFeed } = await import("@/server/hypercerts/queries/event-pages");
    const projectUri = `at://${SUBJECT_TWO}/org.hypercerts.collection/reef`;
    const project = {
      kind: "record",
      uri: projectUri,
      title: "Reef",
      href: `/${SUBJECT_TWO}/project/reef`,
    };
    const badge = { title: "Steward", href: `/${SUBJECT}/badge/sea` };
    vi.stubGlobal("fetch", async () =>
      Response.json({
        feed: [
          event("awarded", ENDORSEMENT_URI, recordRef(projectUri), definition),
          groupView({
            kind: "awarded",
            sortAt,
            count: 5,
            actors: [{ ref: accountRef(AUTHOR) }],
            subjects: [
              { ref: recordRef(projectUri) },
              { ref: accountRef(VIEWER) },
              { ref: recordRef(CERT_URI) },
            ],
            summary: { uri: `${ENDORSEMENT_URI}2`, context: recordRef(definition) },
          }),
        ],
        records: [
          { uri: definition, title: badge.title },
          { uri: projectUri, title: project.title },
          { uri: CERT_URI, title: "Survey" },
        ],
      }),
    );
    expect((await getProfileFeed(AUTHOR)).items).toMatchObject([
      { kind: "awarded", count: 1, badge, recipients: [project] },
      {
        kind: "awarded",
        count: 5,
        badge,
        recipients: [
          project,
          { kind: "account", actor: { did: VIEWER } },
          { kind: "record", uri: CERT_URI, title: "Survey", href: `/${AUTHOR}/activity/act1` },
        ],
      },
    ]);
  });

  it("links single gifts to donors, funded records and bare wallets without aggregating them", async () => {
    const { getProfileFeed } = await import("@/server/hypercerts/queries/event-pages");
    const recorded = `at://${AUTHOR}/org.hypercerts.funding.receipt/recorded`;
    const address = `0x${"a".repeat(40)}`;
    vi.stubGlobal("fetch", async () =>
      Response.json({
        feed: [
          event("gift-received", receipt, accountRef(SUBJECT)),
          event("gift-given", `${receipt}2`, recordRef(PROJECT_URI)),
          event("gift-recorded", recorded),
        ],
        records: [
          ...records,
          { uri: receipt, amount: "42", currency: "usd", from: { did: SUBJECT } },
          { uri: recorded, to: { value: address }, paymentNetwork: "base" },
        ],
      }),
    );
    expect((await getProfileFeed(AUTHOR)).items).toMatchObject([
      {
        kind: "gifts",
        direction: "received",
        count: 1,
        donors: 1,
        targets: [{ kind: "account", actor: { did: SUBJECT } }],
        totals: [{ currency: "USD", amount: "$42.00" }],
      },
      { direction: "given", targets: [{ kind: "record", title: "Restoration" }] },
      {
        direction: "recorded",
        targets: [{ kind: "wallet", href: `https://basescan.org/address/${address}` }],
      },
    ]);
  });

  it("uses the selected child on a timeline, and attributes evaluations to their publisher", async () => {
    const { getTimelinePage } = await import("@/server/hypercerts/queries/event-pages");
    const child = recordRef(CERT_URI);
    const file = `${UPDATE_URI}file`;
    vi.stubGlobal("fetch", async () =>
      Response.json({
        feed: [
          event("project", PROJECT_URI),
          event("activity", CERT_URI),
          event("attachment", file, child),
          event("evaluation", EVALUATION_URI, child),
          event("measurement", MEASUREMENT_URI, child),
          event("badge-unanswered", ENDORSEMENT_URI, child, definition),
          event("gift-received", receipt, accountRef(VIEWER), CERT_URI),
          event("gift-received", `${receipt}2`, accountRef(SUBJECT), PROJECT_URI),
        ],
        records: [
          ...records,
          { uri: CERT_URI, title: "Survey" },
          { uri: file, title: "Data", contentType: "report" },
          {
            uri: EVALUATION_URI,
            summary: "Assessment",
            evaluators: [{ did: VIEWER }],
            score: { min: "1", max: "10", value: "7" },
          },
          { uri: MEASUREMENT_URI, metric: "area", value: "100", unit: "ha" },
          { uri: definition, title: "Steward" },
        ],
      }),
    );
    expect((await getTimelinePage(PROJECT_URI)).items).toMatchObject([
      { kind: "projectCreated", title: "Restoration" },
      { kind: "activity", activity: { title: "Survey" } },
      { kind: "attachment", on: { title: "Survey" }, attachment: { title: "Data" } },
      { kind: "evaluation", evaluation: { author: { did: AUTHOR }, score: { value: "7" } } },
      { kind: "measurement", measurement: { unit: "ha", value: "100" } },
      { kind: "badge", badge: { status: "unanswered", ownerDid: SUBJECT } },
      { kind: "gifts", on: { title: "Survey" } },
      { kind: "gifts", on: null },
    ]);
  });

  it("requires all three feeds to be deployed, with no silent fallback to the API", async () => {
    const { getProfileFeed, getTimelinePage } = await import(
      "@/server/hypercerts/queries/event-pages"
    );
    const { getWorkspaceHistory } = await import("@/server/hypercerts/queries/workspace-history");
    const fetch = vi.fn(async () => Response.json({ error: "UnsupportedFeed" }, { status: 400 }));
    vi.stubGlobal("fetch", fetch);
    for (const load of [
      () => getProfileFeed(AUTHOR),
      () => getTimelinePage(PROJECT_URI),
      () => getWorkspaceHistory(AUTHOR),
    ])
      await expect(load()).rejects.toMatchObject({ code: "UnsupportedFeed" });
    expect(fetch).toHaveBeenCalledTimes(3);
  });
  it("shows authored project updates on anonymous profiles without leaking an acting viewer", async () => {
    const { getProfileFeed } = await import("@/server/hypercerts/queries/event-pages");
    const calls: unknown[] = [];
    vi.stubGlobal("fetch", async (_: unknown, init: RequestInit) => {
      calls.push(JSON.parse(String(init.body)));
      return Response.json({
        feed: [update],
        records,
        actors: [{ did: AUTHOR, displayName: "Marine project" }],
        engagement: [engagement],
        cursor: "next",
      });
    });
    const page = await getProfileFeed(AUTHOR);
    expect(page).toMatchObject({
      items: [
        {
          kind: "update",
          on: { title: "Restoration" },
          update: {
            title: "Kelp garden",
            author: { displayName: "Marine project" },
            subjects: [PROJECT_URI],
          },
        },
      ],
      cursor: "views_next",
    });
    expect(page.seed).toBeUndefined();
    await getProfileFeed(AUTHOR, page.cursor ?? undefined);
    expect(calls).toHaveLength(2);
    expect(calls[0]).not.toHaveProperty("viewerDid");
    expect(calls[1]).toMatchObject({
      feedId: "certified-profile",
      params: { actorDid: AUTHOR },
      cursor: "next",
    });
  });
  it("keeps a subject link when optional display data is missing and rejects misattributed updates", async () => {
    const { getProfileFeed } = await import("@/server/hypercerts/queries/event-pages");
    vi.stubGlobal("fetch", async () =>
      Response.json({ feed: [update], records: [records[0], { uri: PROJECT_URI, title: 42 }] }),
    );
    expect((await getProfileFeed(AUTHOR)).items).toMatchObject([
      { on: { title: "Project", href: `/${AUTHOR}/project/proj1` } },
    ]);
    await expect(getProfileFeed(SUBJECT)).rejects.toThrow("wrong author");
  });
  it("keeps typed activity images and valid update links when another attachment is malformed", async () => {
    const { getProfileFeed } = await import("@/server/hypercerts/queries/event-pages");
    const url = "https://example.org/report.pdf";
    vi.stubGlobal("fetch", async () =>
      Response.json({
        feed: [
          update,
          itemView({ kind: "activity", uri: CERT_URI, actor: accountRef(AUTHOR), sortAt }),
        ],
        records: [
          {
            ...records[0],
            content: [
              { $type: "org.hypercerts.defs#smallBlob", blob: {} },
              { $type: "org.hypercerts.defs#uri", uri: url },
            ],
          },
          {
            uri: CERT_URI,
            title: "Survey",
            image: { $type: "org.hypercerts.defs#smallImage", image: imageBlobRef(IMG_CID) },
            workScope: { $type: "org.hypercerts.workscope.cel", expression: 42 },
          },
        ],
      }),
    );
    expect((await getProfileFeed(AUTHOR)).items).toMatchObject([
      { kind: "update", update: { files: [{ href: url }] } },
      { kind: "activity", activity: { imageUrl: expect.stringContaining(IMG_CID), scope: null } },
    ]);
  });
  it("seeds engagement only for the acting viewer and leaves missing counts for batched reads", async () => {
    const { getTimelinePage } = await import("@/server/hypercerts/queries/event-pages");
    vi.stubGlobal("fetch", async (_: unknown, init: RequestInit) => {
      expect(JSON.parse(String(init.body))).toMatchObject({
        feedId: "certified-timeline",
        viewerDid: VIEWER,
        params: { subject: PROJECT_URI, includeEngagement: true },
        limit: 10,
      });
      return Response.json({
        feed: [update],
        records,
        engagement: [engagement, { ...engagement, viewerDid: AUTHOR, uri: CERT_URI }],
      });
    });
    const page = await getTimelinePage(PROJECT_URI, undefined, VIEWER);
    expect(page.items).toMatchObject([{ kind: "update", on: null, update: { uri: UPDATE_URI } }]);
    const seed = toEventBatchData(page.seed);
    expect(seed?.rows.size).toBe(1);
    expect(commentsBatchQuery([UPDATE_URI], seed).initialData).toMatchObject({
      counts: { [UPDATE_URI]: 1 },
    });
    expect(reactionsBatchQuery([UPDATE_URI], seed).initialData).toMatchObject({
      reactions: { [UPDATE_URI]: { like: { count: 3 } } },
    });
    expect(reactionsBatchQuery([UPDATE_URI, CERT_URI], seed).initialData).toBeUndefined();
  });
  it("scopes fallback batches to the acting viewer when all counts are missing", async () => {
    const { getProfileFeed } = await import("@/server/hypercerts/queries/event-pages");
    vi.stubGlobal("fetch", async () => Response.json({ feed: [update], records }));
    const page = await getProfileFeed(AUTHOR, undefined, VIEWER);
    const seed = toEventBatchData(page.seed);
    expect(seed?.actor).toBe(VIEWER);
    expect(seed?.rows.size).toBe(0);
    expect(reactionsBatchQuery([UPDATE_URI], seed).initialData).toBeUndefined();
    expect(commentsBatchQuery([UPDATE_URI], seed).initialData).toBeUndefined();
  });
  it("uses whole-day counts independent of the display cap, and rejects untrusted funding", async () => {
    const { getProfileFeed } = await import("@/server/hypercerts/queries/event-pages");
    let recorder = "did:plc:7ffezlhobzihdt3nbazysgvr";
    vi.stubGlobal("fetch", async () =>
      Response.json({
        feed: [
          groupView({
            kind: "gift-received",
            sortAt,
            count: 23,
            actors: [{ ref: accountRef(recorder) }],
            subjects: [{ ref: accountRef(SUBJECT) }],
            summary: {
              uri: `at://${recorder}/org.hypercerts.funding.receipt/gift`,
              donors: 12,
              targetCount: 12,
              totals: [{ currency: "USD", amount: "2.20" }],
            },
          }),
        ],
      }),
    );
    expect((await getProfileFeed(AUTHOR)).items).toMatchObject([
      { kind: "gifts", count: 23, donors: 12, targetCount: 12, totals: [{ amount: "$2.20" }] },
    ]);
    recorder = SUBJECT;
    await expect(getProfileFeed(AUTHOR)).rejects.toThrow("Untrusted receipt");
  });
});

describe("workspace history through Views", () => {
  it("expires first pages on writes by any member of the scope and leaves cursors uncached", async () => {
    const { getCombinedWorkspaceHistory } = await import(
      "@/server/hypercerts/queries/workspace-history"
    );
    vi.stubGlobal("fetch", async () => Response.json({ feed: [], cursor: "more" }));
    const { cursor } = await getCombinedWorkspaceHistory(VIEWER, [AUTHOR]);
    expect(cacheLife).toHaveBeenCalledWith({ stale: 0, revalidate: 15, expire: 60 });
    for (const did of [VIEWER, AUTHOR]) {
      expect(vi.mocked(cacheTag).mock.calls.flat()).toEqual(
        expect.arrayContaining([tags.feed(did), tags.actorLikes(did), tags.actorReposts(did)]),
      );
    }
    vi.mocked(cacheLife).mockClear();
    await getCombinedWorkspaceHistory(VIEWER, [AUTHOR], cursor ?? undefined);
    await getCombinedWorkspaceHistory(
      VIEWER,
      Array.from({ length: 22 }, (_, i) => `did:web:g${i}.test`),
    );
    expect(cacheLife).not.toHaveBeenCalled();
  });
  it("uses the badge definition owner's icon when an authorized issuer awards it", async () => {
    const { getWorkspaceHistory } = await import("@/server/hypercerts/queries/workspace-history");
    const badge = `at://${VIEWER}/app.certified.badge.definition/one`;
    vi.stubGlobal("fetch", async () =>
      Response.json({
        feed: [
          itemView({
            kind: "badge",
            uri: ENDORSEMENT_URI,
            actor: accountRef(AUTHOR),
            subject: accountRef(SUBJECT),
            context: recordRef(badge),
            sortAt: "2026-12-01T10:00:00Z",
          }),
        ],
        records: [{ uri: badge, title: "Sea steward", iconCid: IMG_CID }],
      }),
    );
    expect((await getWorkspaceHistory(AUTHOR)).items).toMatchObject([
      {
        target: { label: "Sea steward" },
        imageUrl: expect.stringContaining(`${VIEWER}/${IMG_CID}`),
      },
    ]);
  });
  it("requests one ordered page for the authorized accounts and renders nested action context", async () => {
    const { getCombinedWorkspaceHistory } = await import(
      "@/server/hypercerts/queries/workspace-history"
    );
    const calls: unknown[] = [];
    const sortAt = "2026-12-01T10:00:00Z";
    vi.stubGlobal("fetch", async (_input: RequestInfo | URL, init?: RequestInit) => {
      calls.push(JSON.parse(String(init?.body)));
      return Response.json({
        actors: [
          { did: AUTHOR, displayName: "Team" },
          { did: VIEWER, displayName: "Me" },
        ],
        feed: [
          itemView({
            uri: `at://${VIEWER}/app.certified.feed.like/key`,
            actor: accountRef(VIEWER),
            kind: "like",
            subject: recordRef(UPDATE_URI),
            context: recordRef(CERT_URI),
            sortAt,
          }),
          itemView({
            uri: UPDATE_URI,
            actor: accountRef(AUTHOR),
            kind: "update",
            subject: recordRef(CERT_URI),
            sortAt,
          }),
          itemView({ uri: CERT_URI, actor: accountRef(AUTHOR), kind: "activity", sortAt }),
        ],
        records: [
          { uri: UPDATE_URI, title: "Results" },
          { uri: CERT_URI, title: "Survey" },
        ],
        cursor: "next",
      });
    });
    const page = await getCombinedWorkspaceHistory(VIEWER, [AUTHOR, VIEWER, AUTHOR]);
    expect(calls).toEqual([
      {
        feedId: "certified-workspace",
        limit: 25,
        params: {
          $type: "org.hypercerts.view.certifiedWorkspace#workspaceParams",
          actors: [VIEWER, AUTHOR],
        },
      },
    ]);
    expect(page.items).toMatchObject([
      {
        kind: "like",
        actor: { label: "Me" },
        target: { label: "Results", href: `/${AUTHOR}/activity/act1` },
        context: { label: "Survey" },
      },
      { kind: "update", actor: { label: "Team" }, target: { label: "Survey" }, snippet: "Results" },
      { kind: "activity", target: { label: "Survey" } },
    ]);
    expect(mocks.getRecordTitles).not.toHaveBeenCalled();
    expect(mocks.getActorCards).not.toHaveBeenCalled();
    await getCombinedWorkspaceHistory(VIEWER, [AUTHOR], page.cursor ?? undefined);
    expect(calls[1]).toMatchObject({ cursor: "next" });
    await expect(
      getCombinedWorkspaceHistory(VIEWER, [], page.cursor ?? undefined),
    ).rejects.toMatchObject({ code: "InvalidCursor" });
    expect(calls).toHaveLength(2);
  });

  it("never fetches an empty group scope or accepts an action outside the current membership", async () => {
    const { getCombinedWorkspaceHistory } = await import(
      "@/server/hypercerts/queries/workspace-history"
    );
    const fetch = vi.fn(async () =>
      Response.json({
        feed: [
          itemView({
            uri: UPDATE_URI,
            actor: accountRef(AUTHOR),
            kind: "update",
            sortAt: "2026-12-01T10:00:00Z",
          }),
        ],
        records: [],
        actors: [],
      }),
    );
    vi.stubGlobal("fetch", fetch);
    expect(await getCombinedWorkspaceHistory(VIEWER, [], undefined, "groups")).toMatchObject({
      items: [],
      cursor: null,
    });
    expect(fetch).not.toHaveBeenCalled();
    await expect(
      getCombinedWorkspaceHistory(VIEWER, [SUBJECT], undefined, "groups"),
    ).rejects.toThrow("Invalid workspace action");
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("isolates the groups tab after a membership change even when no page has a cursor", async () => {
    const { getCombinedWorkspaceHistory } = await import(
      "@/server/hypercerts/queries/workspace-history"
    );
    vi.stubGlobal("fetch", async () => Response.json({ feed: [] }));
    const key = async (groups: string[]) => {
      const { scopeKey } = await getCombinedWorkspaceHistory(VIEWER, groups);
      return queryKeys.workspaceHistory(VIEWER, "groups", scopeKey);
    };
    const first = await key([AUTHOR, SUBJECT]);
    expect(await key([SUBJECT, AUTHOR])).toEqual(first);
    expect(await key([SUBJECT])).not.toEqual(first);
  });

  it("sends every membership in one call, even at the CGS limit", async () => {
    const { getCombinedWorkspaceHistory } = await import(
      "@/server/hypercerts/queries/workspace-history"
    );
    const groups = Array.from({ length: 1000 }, (_, i) => `did:web:org${i}.test`);
    const fetch = vi.fn(async (_: unknown, init: RequestInit) => {
      expect(JSON.parse(String(init.body)).params.actors).toEqual([VIEWER, ...groups.sort()]);
      return Response.json({ feed: [] });
    });
    vi.stubGlobal("fetch", fetch);
    await getCombinedWorkspaceHistory(VIEWER, groups);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});

describe("getNetworkFeed", () => {
  const row = {
    uri: UPDATE_URI,
    viewerDid: VIEWER,
    likeCount: 3,
    repostCount: 1,
    replyCount: 0,
    viewerLike: `at://${VIEWER}/app.certified.feed.like/like1`,
    viewerRepost: null,
  };
  const update = {
    feed: [
      itemView({
        uri: UPDATE_URI,
        kind: "update",
        actor: accountRef(AUTHOR),
        sortAt: "2026-07-01T10:00:00.000Z",
      }),
    ],
    actors: [{ did: AUTHOR, displayName: "Author" }],
    records: [{ uri: UPDATE_URI, title: "Update" }],
  };

  it("seeds both social queries for the acting account, including zero counts and undo URIs", async () => {
    const fetch = vi.fn(async () => Response.json({ ...update, engagement: [row] }));
    vi.stubGlobal("fetch", fetch);
    const page = await getNetworkFeed({ viewerDid: VIEWER });
    expect(fetch).toHaveBeenCalledTimes(1);
    const data = toFeedBatchData(page.items, VIEWER, 123);
    expect(reactionsBatchQuery([UPDATE_URI], data).initialData).toEqual({
      actor: VIEWER,
      reactions: {
        [UPDATE_URI]: { like: { count: 3, uri: row.viewerLike }, repost: { count: 1, uri: null } },
      },
    });
    expect(commentsBatchQuery([UPDATE_URI], data).initialData).toEqual({
      actor: VIEWER,
      counts: { [UPDATE_URI]: 0 },
    });
    const switched = toFeedBatchData(page.items, AUTHOR, 123);
    expect(reactionsBatchQuery([UPDATE_URI], switched).initialData).toBeUndefined();
    expect(reactionsBatchQuery([UPDATE_URI], switched).queryKey).not.toEqual(
      reactionsBatchQuery([UPDATE_URI], data).queryKey,
    );
    expect(commentsBatchQuery([UPDATE_URI, CERT_URI], data).initialData).toBeUndefined();
    expect(reactionsBatchQuery([UPDATE_URI, CERT_URI], data).initialData).toBeUndefined();
  });

  it.each([
    { viewerDid: AUTHOR },
    { likeCount: -1 },
    { replyCount: 1.5 },
    { viewerRepost: undefined },
    { viewerLike: `at://${AUTHOR}/app.certified.feed.like/other` },
    { viewerLike: UPDATE_URI },
  ])("falls back to the batch readers for incomplete or unsafe data %o", async (bad) => {
    vi.stubGlobal("fetch", async () =>
      Response.json({ ...update, engagement: [{ ...row, ...bad }] }),
    );
    const page = await getNetworkFeed({ viewerDid: VIEWER });
    expect(page.items).toHaveLength(1);
    expect(page.items[0]).not.toHaveProperty("engagement");
  });

  it("retries once without the opt-in when an older Views rejects it, preserving the cursor", async () => {
    const requests: Record<string, unknown>[] = [];
    vi.stubGlobal("fetch", async (_input: RequestInfo | URL, init?: RequestInit) => {
      requests.push(JSON.parse(String(init?.body)));
      return requests.length === 1
        ? Response.json(
            { error: "InvalidRequest", message: 'contains unsupported fields "includeEngagement"' },
            { status: 400 },
          )
        : Response.json(update);
    });
    const page = await getNetworkFeed({ viewerDid: VIEWER, cursor: "next" });
    expect(requests).toHaveLength(2);
    expect(requests[0].params).toHaveProperty("includeEngagement", true);
    expect(requests[1].params).not.toHaveProperty("includeEngagement");
    expect(requests[1].cursor).toBe("next");
    expect(page.items[0]).toMatchObject({ uri: UPDATE_URI });
    expect(page.items[0]).not.toHaveProperty("engagement");
  });

  it("posts the certified-network request, maps every supported view kind, hydrates actors, and resolves targets", async () => {
    const requests: { url: string; body: unknown }[] = [];
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      requests.push({
        url: String(input),
        body: init?.body ? JSON.parse(String(init.body)) : null,
      });
      return Response.json({
        feed: [
          itemView({
            uri: CERT_URI,
            kind: "cert",
            actor: accountRef(AUTHOR),
            sortAt: "2026-07-01T10:00:00.000Z",
            createdAt: "2026-07-01T10:00:00.000Z",
          }),
          itemView({
            uri: COLLECTION_URI,
            kind: "collection",
            actor: accountRef(AUTHOR),
            sortAt: "2026-07-01T11:00:00.000Z",
            createdAt: "2026-07-01T11:00:00.000Z",
          }),
          itemView({
            uri: PROJECT_URI,
            kind: "project-with-cert",
            actor: accountRef(AUTHOR),
            subject: recordRef(CERT_URI, "bafycid"),
            sortAt: "2026-07-01T12:00:00.000Z",
            createdAt: "2026-07-01T12:00:00.000Z",
          }),
          itemView({
            uri: UPDATE_URI,
            kind: "update",
            actor: accountRef(AUTHOR),
            context: recordRef(CERT_URI, "bafycid"),
            sortAt: "2026-07-02T10:00:00.000Z",
            createdAt: "2026-07-02T10:00:00.000Z",
          }),
          itemView({
            uri: EVALUATION_URI,
            kind: "evaluation",
            actor: accountRef(AUTHOR),
            subject: recordRef(CERT_URI, "bafycid"),
            sortAt: "2026-07-02T11:00:00.000Z",
            createdAt: "2026-07-02T11:00:00.000Z",
          }),
          itemView({
            uri: MEASUREMENT_URI,
            kind: "measurement",
            actor: accountRef(AUTHOR),
            context: recordRef(PROJECT_URI, "bafycid"),
            sortAt: "2026-07-02T12:00:00.000Z",
            createdAt: "2026-07-02T12:00:00.000Z",
          }),
          itemView({
            uri: ENDORSEMENT_URI,
            kind: "endorsement",
            actor: accountRef(AUTHOR),
            subject: accountRef(SUBJECT),
            sortAt: "2026-07-03T10:00:00.000Z",
            createdAt: "2026-07-03T10:00:00.000Z",
          }),
          itemView({
            uri: FUTURE_URI,
            kind: "repost",
            actor: accountRef(AUTHOR),
            sortAt: "2026-07-03T11:00:00.000Z",
            createdAt: "2026-07-03T11:00:00.000Z",
          }),
        ],
        actors: [
          {
            did: AUTHOR,
            handle: "author.certified.one",
            displayName: "Forest Org",
            avatar: "https://cdn.example/forest.jpg",
            isOrganization: true,
          },
          {
            did: SUBJECT,
            handle: "river.certified.one",
            displayName: "River Steward",
            isOrganization: false,
          },
        ],
        records: [
          {
            $type: "org.hypercerts.view.defs#activityRecordView",
            uri: CERT_URI,
            cid: "bafycert",
            title: "Tree Planting",
            shortDescription: "Planted 1000 native trees",
            imageUrl: "https://cdn.example/cert.jpg",
            createdAt: "2026-07-01T10:00:00.000Z",
            startDate: "2026-06-01T00:00:00.000Z",
            endDate: "2026-06-30T00:00:00.000Z",
            locationCount: 2,
          },
          {
            $type: "org.hypercerts.view.defs#collectionRecordView",
            uri: COLLECTION_URI,
            cid: "bafycol",
            collectionType: "project",
            title: "Seed Bank",
            shortDescription: "Local seed collection",
            imageUrl: "https://cdn.example/collection.jpg",
            createdAt: "2026-07-01T11:00:00.000Z",
            itemCount: 1,
          },
          {
            $type: "org.hypercerts.view.defs#collectionRecordView",
            uri: PROJECT_URI,
            cid: "bafyproj",
            collectionType: "project",
            title: "Mangrove Restore",
            shortDescription: "Coastal restoration",
            imageUrl: "https://cdn.example/mangrove.jpg",
            createdAt: "2026-07-01T12:00:00.000Z",
            itemCount: 3,
          },
          {
            $type: "org.hypercerts.view.defs#updateRecordView",
            uri: UPDATE_URI,
            cid: "bafyupd",
            title: "Month 1 report",
            shortDescription: "90% survival rate",
            imageUrl: "https://cdn.example/update.jpg",
            createdAt: "2026-07-02T10:00:00.000Z",
            target: { uri: CERT_URI, cid: "bafycert" },
          },
          {
            $type: "org.hypercerts.view.defs#recordViewBasic",
            uri: EVALUATION_URI,
            cid: "bafyeval",
            subtype: "evaluation",
            shortDescription: "Strong evidence of impact",
          },
          {
            $type: "org.hypercerts.view.defs#recordViewBasic",
            uri: MEASUREMENT_URI,
            cid: "bafymeas",
            subtype: "measurement",
            title: "Carbon sequestered (tCO2e)",
            shortDescription: "Monthly sample",
          },
        ],
        cursor: "next-cursor-token",
      });
    });

    const page = await getNetworkFeed({
      viewerDid: VIEWER,
      trustedEvaluators: [EVALUATOR],
      organizationQuality: { allowed: ["high-quality"], includeUnrated: false },
      kinds: [
        "cert",
        "collection",
        "project-with-cert",
        "update",
        "evaluation",
        "measurement",
        "endorsement",
      ],
      limit: 20,
    });

    expect(HYPERCERTS_FEED_ID).toBe("certified-network");
    expect(requests).toHaveLength(1);
    expect(requests[0].url).toContain("/xrpc/org.hypercerts.view.getFeed");
    expect(requests[0].body).toEqual({
      feedId: HYPERCERTS_FEED_ID,
      viewerDid: VIEWER,
      params: {
        $type: "org.hypercerts.view.certifiedNetwork#networkParams",
        includeEngagement: true,
        trustedEvaluators: [EVALUATOR],
        organizationQuality: { allowed: ["high-quality"], includeUnrated: false },
        kinds: [
          "cert",
          "collection",
          "project-with-cert",
          "update",
          "evaluation",
          "measurement",
          "endorsement",
        ],
      },
      limit: 20,
    });
    expect(mocks.getRecordTitles).not.toHaveBeenCalled();
    expect(mocks.getHandle).not.toHaveBeenCalled();

    expect(page.cursor).toBe("next-cursor-token");
    expect(page.items.map((entry) => entry.kind)).toEqual([
      "cert",
      "collection",
      "project-with-cert",
      "update",
      "evaluation",
      "measurement",
      "endorsement",
      "unknown",
    ]);

    expect(page.items[0]).toMatchObject({
      kind: "cert",
      href: `/${AUTHOR}/activity/act1`,
      title: "Tree Planting",
      summary: "Planted 1000 native trees",
      meta: "1 Jun 2026 – 30 Jun 2026 · 2 locations",
      dateLabel: "1 Jul 2026",
      actor: {
        did: AUTHOR,
        handle: "author.certified.one",
        displayName: "Forest Org",
        avatarUrl: "https://cdn.example/forest.jpg",
        isOrganization: true,
      },
    });
    expect(page.items[0].kind === "cert" && page.items[0].imageUrl).toBe(
      "https://cdn.example/cert.jpg",
    );

    expect(page.items[1]).toMatchObject({
      kind: "collection",
      href: `/${AUTHOR}/project/col1`,
      title: "Seed Bank",
      summary: "Local seed collection",
      meta: "1 activity",
      dateLabel: "1 Jul 2026",
    });
    expect(page.items[1].kind === "collection" && page.items[1].imageUrl).toBe(
      "https://cdn.example/collection.jpg",
    );

    expect(page.items[2]).toMatchObject({
      kind: "project-with-cert",
      href: `/${AUTHOR}/project/proj1`,
      title: "Mangrove Restore",
      summary: "Coastal restoration",
      meta: "3 activities",
      imageUrl: "https://cdn.example/mangrove.jpg",
    });

    expect(page.items[3]).toMatchObject({
      kind: "update",
      title: "Month 1 report",
      summary: "90% survival rate",
      target: { title: "Tree Planting", href: `/${AUTHOR}/activity/act1` },
      dateLabel: "2 Jul 2026",
    });
    expect(page.items[3].kind === "update" && page.items[3].imageUrl).toBe(
      "https://cdn.example/update.jpg",
    );

    expect(page.items[4]).toMatchObject({
      kind: "evaluation",
      summary: "Strong evidence of impact",
      target: { title: "Tree Planting", href: `/${AUTHOR}/activity/act1` },
      dateLabel: "2 Jul 2026",
    });

    expect(page.items[5]).toMatchObject({
      kind: "measurement",
      metric: "Carbon sequestered (tCO2e)",
      target: { title: "Mangrove Restore", href: `/${AUTHOR}/project/proj1` },
      dateLabel: "2 Jul 2026",
    });

    expect(page.items[6]).toMatchObject({
      kind: "endorsement",
      actor: { did: AUTHOR },
      subject: {
        did: SUBJECT,
        handle: "river.certified.one",
        displayName: "River Steward",
        isOrganization: false,
      },
      dateLabel: "3 Jul 2026",
    });

    expect(page.items[7]).toMatchObject({
      kind: "unknown",
      rawKind: "repost",
      actor: { did: AUTHOR },
      dateLabel: "3 Jul 2026",
    });
  });

  it("maps endorsement groupView rows into one entry per listed subject with the shared actor", async () => {
    vi.stubGlobal("fetch", async () =>
      Response.json({
        feed: [
          groupView({
            kind: "endorsement",
            count: 27,
            anchor: "actor",
            actors: [{ ref: accountRef(AUTHOR) }],
            subjects: [{ ref: accountRef(SUBJECT) }, { ref: accountRef(SUBJECT_TWO) }],
            from: "2026-07-03T10:00:00.000Z",
            sortAt: "2026-07-03T10:45:00.000Z",
          }),
          groupView({
            kind: "repost",
            count: 4,
            anchor: "actor",
            actors: [{ ref: accountRef(AUTHOR) }],
            subjects: [{ ref: accountRef(SUBJECT) }],
            from: "2026-07-03T10:00:00.000Z",
            sortAt: "2026-07-03T10:45:00.000Z",
          }),
        ],
        actors: [
          { did: AUTHOR, handle: "author.certified.one", displayName: "Forest Org" },
          { did: SUBJECT, handle: "river.certified.one", displayName: "River Steward" },
          { did: SUBJECT_TWO },
        ],
        records: [],
      }),
    );

    const page = await getNetworkFeed({ viewerDid: VIEWER });
    expect(page.items).toHaveLength(2);
    expect(page.items.map((entry) => entry.kind)).toEqual(["endorsement", "endorsement"]);
    expect(
      page.items.map((entry) => (entry.kind === "endorsement" ? entry.subject.did : null)),
    ).toEqual([SUBJECT, SUBJECT_TWO]);
    for (const entry of page.items) {
      expect(entry).toMatchObject({
        actor: { did: AUTHOR, displayName: "Forest Org" },
        createdAt: "2026-07-03T10:45:00.000Z",
        dateLabel: "3 Jul 2026",
      });
    }
    expect(page.items[0].kind === "endorsement" && page.items[0].subject).toMatchObject({
      did: SUBJECT,
      handle: "river.certified.one",
      displayName: "River Steward",
    });
    expect(page.items[1].kind === "endorsement" && page.items[1].subject).toMatchObject({
      did: SUBJECT_TWO,
      handle: null,
      displayName: SUBJECT_TWO,
      avatarUrl: null,
      isOrganization: false,
    });
    expect(new Set(page.items.map((entry) => entry.uri)).size).toBe(2);
    for (const entry of page.items) {
      expect(entry).toMatchObject({ kind: "endorsement", groupCount: 27 });
    }
    const firstKey = page.items[0].kind === "endorsement" ? page.items[0].groupKey : null;
    const secondKey = page.items[1].kind === "endorsement" ? page.items[1].groupKey : null;
    expect(firstKey).toBeTruthy();
    expect(secondKey).toBe(firstKey);
    const grouped = groupNetworkFeed(page.items);
    expect(grouped).toHaveLength(1);
    expect(grouped[0]).toMatchObject({ type: "endorsementGroup", total: 27 });
    expect(grouped[0].type === "endorsementGroup" && grouped[0].subjects).toHaveLength(2);
  });

  it("skips endorsement groups without listed subjects, logging one bounded count per page", async () => {
    vi.stubGlobal("fetch", async () =>
      Response.json({
        feed: [
          groupView({
            kind: "endorsement",
            count: 27,
            anchor: "actor",
            actors: [{ ref: accountRef(AUTHOR) }],
            from: "2026-07-03T10:00:00.000Z",
            sortAt: "2026-07-03T10:45:00.000Z",
          }),
          groupView({
            kind: "endorsement",
            count: 4,
            anchor: "actor",
            actors: [{ ref: accountRef(AUTHOR) }],
            subjects: [],
            from: "2026-07-03T10:00:00.000Z",
            sortAt: "2026-07-03T10:46:00.000Z",
          }),
        ],
        actors: [{ did: AUTHOR, handle: "author.certified.one", displayName: "Forest Org" }],
        records: [],
      }),
    );

    const page = await getNetworkFeed({ viewerDid: VIEWER });
    expect(page.items).toEqual([]);
    expect(mocks.logError).toHaveBeenCalledTimes(1);
    expect(mocks.logError).toHaveBeenCalledWith(
      "[feed] endorsement groups with no listed subjects skipped",
      expect.any(Error),
      { count: 2 },
    );
  });

  it("drops the handle.invalid sentinel when hydrating actors", async () => {
    vi.stubGlobal("fetch", async () =>
      Response.json({
        feed: [
          itemView({
            uri: ENDORSEMENT_URI,
            kind: "endorsement",
            actor: accountRef(AUTHOR),
            subject: accountRef(SUBJECT),
            sortAt: "2026-07-03T10:00:00.000Z",
            createdAt: "2026-07-03T10:00:00.000Z",
          }),
        ],
        actors: [{ did: AUTHOR, handle: "handle.invalid" }, { did: SUBJECT }],
        records: [],
      }),
    );

    const page = await getNetworkFeed({ viewerDid: VIEWER });
    expect(page.items[0]).toMatchObject({
      kind: "endorsement",
      actor: { did: AUTHOR, handle: null, displayName: AUTHOR },
    });
    expect(JSON.stringify(page.items)).not.toContain("handle.invalid");
  });

  it("falls back to sortAt for an item's createdAt and date", async () => {
    vi.stubGlobal("fetch", async () =>
      Response.json({
        feed: [
          itemView({
            uri: ENDORSEMENT_URI,
            kind: "endorsement",
            actor: accountRef(AUTHOR),
            subject: accountRef(SUBJECT),
            sortAt: "2026-07-03T10:45:00.000Z",
          }),
        ],
        actors: [{ did: AUTHOR, handle: "author.certified.one" }, { did: SUBJECT }],
        records: [],
      }),
    );

    const page = await getNetworkFeed({ viewerDid: VIEWER });
    expect(page.items[0]).toMatchObject({
      kind: "endorsement",
      createdAt: "2026-07-03T10:45:00.000Z",
      dateLabel: "3 Jul 2026",
    });
  });

  it("batches only missing or blank target titles and keeps a link for unresolved records", async () => {
    mocks.getRecordTitles.mockResolvedValueOnce(
      new Map([[CERT_URI, { title: "Tree Planting", href: `/${AUTHOR}/activity/act1` }]]),
    );
    vi.stubGlobal("fetch", async () =>
      Response.json({
        feed: [PROJECT_URI, CERT_URI, COLLECTION_URI, CERT_URI].map((target, i) =>
          itemView({
            uri: `${UPDATE_URI}${i}`,
            kind: "update",
            actor: accountRef(AUTHOR),
            context: recordRef(target),
          }),
        ),
        actors: [{ did: AUTHOR }],
        records: [
          { uri: PROJECT_URI, title: "Mangrove Restore" },
          { uri: CERT_URI, title: "   " },
        ],
      }),
    );

    const page = await getNetworkFeed({ viewerDid: VIEWER });
    expect(mocks.getRecordTitles).toHaveBeenCalledExactlyOnceWith([CERT_URI, COLLECTION_URI]);
    expect(page.items).toMatchObject([
      { target: { title: "Mangrove Restore", href: `/${AUTHOR}/project/proj1` } },
      { target: { title: "Tree Planting", href: `/${AUTHOR}/activity/act1` } },
      { target: { title: "a project", href: `/${AUTHOR}/project/col1` } },
      { target: { title: "Tree Planting", href: `/${AUTHOR}/activity/act1` } },
    ]);
  });

  it("maps recordViewBasic fallback views, direct-URL media, and context-referenced update targets", async () => {
    vi.stubGlobal("fetch", async () =>
      Response.json({
        feed: [
          itemView({
            uri: CERT_URI,
            kind: "cert",
            actor: accountRef(AUTHOR),
            sortAt: "2026-07-01T10:00:00.000Z",
            createdAt: "2026-07-01T10:00:00.000Z",
          }),
          itemView({
            uri: COLLECTION_URI,
            kind: "collection",
            actor: accountRef(AUTHOR),
            sortAt: "2026-07-01T11:00:00.000Z",
            createdAt: "2026-07-01T11:00:00.000Z",
          }),
          itemView({
            uri: UPDATE_URI,
            kind: "update",
            actor: accountRef(AUTHOR),
            context: recordRef(CERT_URI, "bafycid"),
            sortAt: "2026-07-02T10:00:00.000Z",
            createdAt: "2026-07-02T10:00:00.000Z",
          }),
        ],
        actors: [{ did: AUTHOR }],
        records: [
          {
            $type: "org.hypercerts.view.defs#recordViewBasic",
            uri: CERT_URI,
            subtype: "activity",
            title: "Bare Activity",
            shortDescription: "Basic summary",
            imageUrl: "https://cdn.example/bare.jpg",
          },
          {
            $type: "org.hypercerts.view.defs#recordViewBasic",
            uri: COLLECTION_URI,
            subtype: "collection",
            title: "Bare Collection",
            shortDescription: "Basic project",
            imageUrl: "https://cdn.example/bare-collection.jpg",
          },
          {
            $type: "org.hypercerts.view.defs#recordViewBasic",
            uri: UPDATE_URI,
            subtype: "update",
            title: "Bare Update",
            shortDescription: "Basic update",
            imageUrl: "https://cdn.example/bare-update.jpg",
          },
        ],
      }),
    );

    const page = await getNetworkFeed({ viewerDid: VIEWER });
    expect(mocks.getRecordTitles).not.toHaveBeenCalled();
    expect(page.items).toHaveLength(3);
    expect(page.items[0]).toMatchObject({
      kind: "cert",
      title: "Bare Activity",
      summary: "Basic summary",
      meta: null,
      imageUrl: "https://cdn.example/bare.jpg",
      actor: {
        did: AUTHOR,
        handle: null,
        displayName: AUTHOR,
        avatarUrl: null,
        isOrganization: false,
      },
    });
    expect(page.items[1]).toMatchObject({
      kind: "collection",
      title: "Bare Collection",
      summary: "Basic project",
      meta: null,
      imageUrl: "https://cdn.example/bare-collection.jpg",
    });
    expect(page.items[2]).toMatchObject({
      kind: "update",
      title: "Bare Update",
      summary: "Basic update",
      imageUrl: "https://cdn.example/bare-update.jpg",
      target: { title: "Bare Activity", href: `/${AUTHOR}/activity/act1` },
    });
  });

  it("prefers avatarUrl, keeps legacy strings, and ignores avatar source refs", async () => {
    vi.stubGlobal("fetch", async () =>
      Response.json({
        feed: [
          itemView({
            uri: `at://${AUTHOR}/app.certified.badge.award/aw1`,
            kind: "endorsement",
            actor: accountRef(AUTHOR),
            subject: accountRef(SUBJECT),
            sortAt: "2026-07-03T10:00:00.000Z",
          }),
          itemView({
            uri: `at://${AUTHOR}/app.certified.badge.award/aw2`,
            kind: "endorsement",
            actor: accountRef(SUBJECT),
            subject: accountRef(SUBJECT),
            sortAt: "2026-07-03T11:00:00.000Z",
          }),
          itemView({
            uri: `at://${AUTHOR}/app.certified.badge.award/aw3`,
            kind: "endorsement",
            actor: accountRef(SUBJECT_TWO),
            subject: accountRef(SUBJECT),
            sortAt: "2026-07-03T12:00:00.000Z",
          }),
          itemView({
            uri: `at://${AUTHOR}/app.certified.badge.award/aw4`,
            kind: "endorsement",
            actor: accountRef(EVALUATOR),
            subject: accountRef(SUBJECT),
            sortAt: "2026-07-03T13:00:00.000Z",
          }),
        ],
        actors: [
          {
            did: AUTHOR,
            avatarUrl: "https://views.example/ready-avatar.jpg",
            avatar: "https://cdn.example/legacy-avatar.jpg",
          },
          {
            did: SUBJECT,
            avatarUrl: "http://insecure.example/avatar.jpg",
            avatar: "https://cdn.example/legacy-avatar.jpg",
          },
          { did: SUBJECT_TWO, avatarUrl: "http://insecure.example/only-avatar.jpg" },
          {
            did: EVALUATOR,
            avatar: {
              $type: "org.hypercerts.defs#smallImage",
              image: imageBlobRef(IMG_CID),
            },
          },
        ],
        records: [],
      }),
    );

    const page = await getNetworkFeed({ viewerDid: VIEWER });
    expect(page.items.map((entry) => entry.actor.avatarUrl)).toEqual([
      "https://views.example/ready-avatar.jpg",
      "https://cdn.example/legacy-avatar.jpg",
      null,
      null,
    ]);
  });

  it("prefers ready imageUrl for basic and typed record views", async () => {
    const BASIC_URI = `at://${AUTHOR}/org.hypercerts.claim.activity/basic1`;
    vi.stubGlobal("fetch", async () =>
      Response.json({
        feed: [
          itemView({
            uri: CERT_URI,
            kind: "cert",
            actor: accountRef(AUTHOR),
            sortAt: "2026-07-01T10:00:00.000Z",
          }),
          itemView({
            uri: PROJECT_URI,
            kind: "project-with-cert",
            actor: accountRef(AUTHOR),
            subject: recordRef(CERT_URI, "bafycid"),
            sortAt: "2026-07-01T11:00:00.000Z",
          }),
          itemView({
            uri: UPDATE_URI,
            kind: "update",
            actor: accountRef(AUTHOR),
            context: recordRef(CERT_URI, "bafycid"),
            sortAt: "2026-07-01T12:00:00.000Z",
          }),
          itemView({
            uri: BASIC_URI,
            kind: "cert",
            actor: accountRef(AUTHOR),
            sortAt: "2026-07-01T13:00:00.000Z",
          }),
        ],
        actors: [{ did: AUTHOR }],
        records: [
          {
            $type: "org.hypercerts.view.defs#activityRecordView",
            uri: CERT_URI,
            title: "Typed Cert",
            imageUrl: "https://views.example/cert.jpg",
            image: {
              $type: "org.hypercerts.defs#smallImage",
              image: imageBlobRef(IMG_CID),
            },
          },
          {
            $type: "org.hypercerts.view.defs#collectionRecordView",
            uri: PROJECT_URI,
            collectionType: "project",
            title: "Typed Project",
            imageUrl: "https://views.example/project.jpg",
            image: { $type: "org.hypercerts.defs#uri", uri: "https://legacy.example/project.jpg" },
          },
          {
            $type: "org.hypercerts.view.defs#updateRecordView",
            uri: UPDATE_URI,
            title: "Typed Update",
            imageUrl: "https://views.example/update.jpg",
            image: {
              $type: "org.hypercerts.defs#smallBlob",
              blob: imageBlobRef(OTHER_CID),
            },
            target: { uri: CERT_URI, cid: "bafycid" },
          },
          {
            $type: "org.hypercerts.view.defs#recordViewBasic",
            uri: BASIC_URI,
            subtype: "activity",
            title: "Basic Cert",
            imageUrl: "https://views.example/basic.jpg",
            image: "https://legacy.example/basic.jpg",
          },
        ],
      }),
    );

    const page = await getNetworkFeed({ viewerDid: VIEWER });
    expect(page.items).toMatchObject([
      { kind: "cert", imageUrl: "https://views.example/cert.jpg" },
      { kind: "project-with-cert", imageUrl: "https://views.example/project.jpg" },
      { kind: "update", imageUrl: "https://views.example/update.jpg" },
      { kind: "cert", imageUrl: "https://views.example/basic.jpg" },
    ]);
  });

  it("shows no image when imageUrl is unsafe or missing, ignoring the source ref", async () => {
    vi.stubGlobal("fetch", async () =>
      Response.json({
        feed: [
          itemView({
            uri: CERT_URI,
            kind: "cert",
            actor: accountRef(AUTHOR),
            sortAt: "2026-07-01T10:00:00.000Z",
          }),
          itemView({
            uri: COLLECTION_URI,
            kind: "collection",
            actor: accountRef(AUTHOR),
            sortAt: "2026-07-01T11:00:00.000Z",
          }),
          itemView({
            uri: UPDATE_URI,
            kind: "update",
            actor: accountRef(AUTHOR),
            context: recordRef(CERT_URI, "bafycid"),
            sortAt: "2026-07-01T12:00:00.000Z",
          }),
        ],
        actors: [{ did: AUTHOR }],
        records: [
          {
            $type: "org.hypercerts.view.defs#recordViewBasic",
            uri: CERT_URI,
            subtype: "activity",
            title: "Basic Cert",
            imageUrl: "http://insecure.example/basic.jpg",
            image: "https://legacy.example/basic.jpg",
          },
          {
            $type: "org.hypercerts.view.defs#collectionRecordView",
            uri: COLLECTION_URI,
            collectionType: "project",
            title: "Typed Collection",
            imageUrl: "javascript:alert(1)",
            image: {
              $type: "org.hypercerts.defs#smallImage",
              image: imageBlobRef(IMG_CID),
            },
          },
          {
            $type: "org.hypercerts.view.defs#updateRecordView",
            uri: UPDATE_URI,
            title: "Typed Update",
            image: {
              $type: "org.hypercerts.defs#smallBlob",
              blob: imageBlobRef(OTHER_CID),
            },
            target: { uri: CERT_URI, cid: "bafycid" },
          },
        ],
      }),
    );

    const page = await getNetworkFeed({ viewerDid: VIEWER });
    expect(page.items).toMatchObject([
      { kind: "cert", imageUrl: null },
      { kind: "collection", imageUrl: null },
      { kind: "update", imageUrl: null },
    ]);
  });

  it("skips rows with referenced actors missing from actors[] and logs only the DIDs", async () => {
    const missingSubject = "did:plc:missing55555555555555555555";
    const missingActor = "did:plc:missing66666666666666666666";
    vi.stubGlobal("fetch", async () =>
      Response.json({
        feed: [
          itemView({
            uri: ENDORSEMENT_URI,
            kind: "endorsement",
            actor: accountRef(AUTHOR),
            subject: accountRef(SUBJECT),
            sortAt: "2026-07-03T10:00:00.000Z",
            createdAt: "2026-07-03T10:00:00.000Z",
          }),
          itemView({
            uri: `at://${AUTHOR}/app.certified.badge.award/aw2`,
            kind: "endorsement",
            actor: accountRef(AUTHOR),
            subject: accountRef(missingSubject),
            sortAt: "2026-07-03T11:00:00.000Z",
            createdAt: "2026-07-03T11:00:00.000Z",
          }),
          itemView({
            uri: CERT_URI,
            kind: "cert",
            actor: accountRef(missingActor),
            sortAt: "2026-07-03T12:00:00.000Z",
            createdAt: "2026-07-03T12:00:00.000Z",
          }),
        ],
        actors: [
          {
            did: AUTHOR,
            handle: "author.certified.one",
            displayName: "Forest Org",
            avatar: "https://cdn.example/forest.jpg",
            isOrganization: true,
          },
          {
            did: SUBJECT,
            handle: "river.certified.one",
            displayName: "River Steward",
            avatar: "https://cdn.example/river.jpg",
            isOrganization: true,
          },
        ],
        records: [
          {
            $type: "org.hypercerts.view.defs#activityRecordView",
            uri: CERT_URI,
            title: "Private Title",
          },
        ],
      }),
    );

    const page = await getNetworkFeed({ viewerDid: VIEWER });
    expect(mocks.getHandle).not.toHaveBeenCalled();
    expect(mocks.getActorCards).not.toHaveBeenCalled();
    expect(page.items).toEqual([
      expect.objectContaining({
        kind: "endorsement",
        actor: expect.objectContaining({
          did: AUTHOR,
          handle: "author.certified.one",
          displayName: "Forest Org",
          avatarUrl: "https://cdn.example/forest.jpg",
          isOrganization: true,
        }),
        subject: expect.objectContaining({
          did: SUBJECT,
          handle: "river.certified.one",
          displayName: "River Steward",
          avatarUrl: "https://cdn.example/river.jpg",
          isOrganization: true,
        }),
      }),
    ]);
    expect(mocks.logError).toHaveBeenCalledTimes(2);
    expect(mocks.logError).toHaveBeenCalledWith(
      "[feed] referenced actor missing from hydrated actors",
      expect.any(Error),
      { did: missingSubject },
    );
    expect(mocks.logError).toHaveBeenCalledWith(
      "[feed] referenced actor missing from hydrated actors",
      expect.any(Error),
      { did: missingActor },
    );
    const logged = JSON.stringify(mocks.logError.mock.calls);
    expect(logged).not.toContain(CERT_URI);
    expect(logged).not.toContain("Private Title");
  });

  it("defaults the limit to 30, clamps it to 1–50, forwards the cursor, and omits empty optional params", async () => {
    const requests: Record<string, unknown>[] = [];
    vi.stubGlobal("fetch", async (_input: RequestInfo | URL, init?: RequestInit) => {
      requests.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return Response.json({ feed: [] });
    });

    await getNetworkFeed({ viewerDid: VIEWER, cursor: "next-cursor" });
    await getNetworkFeed({
      viewerDid: VIEWER,
      limit: 0,
      trustedEvaluators: ["not-a-did", EVALUATOR],
    });
    await getNetworkFeed({ viewerDid: VIEWER, limit: 100, kinds: [] });

    expect(requests[0]).toEqual({
      feedId: "certified-network",
      viewerDid: VIEWER,
      params: {
        $type: "org.hypercerts.view.certifiedNetwork#networkParams",
        includeEngagement: true,
        organizationQuality: { allowed: ["high-quality", "standard"], includeUnrated: true },
      },
      limit: 30,
      cursor: "next-cursor",
    });
    expect(requests[1]).toEqual({
      feedId: "certified-network",
      viewerDid: VIEWER,
      params: {
        $type: "org.hypercerts.view.certifiedNetwork#networkParams",
        includeEngagement: true,
        trustedEvaluators: [EVALUATOR],
        organizationQuality: { allowed: ["high-quality", "standard"], includeUnrated: true },
      },
      limit: 1,
    });
    expect(requests[2]).toMatchObject({ limit: 50 });
    expect(requests[2]).not.toHaveProperty("cursor");
    expect(requests[2].params).not.toHaveProperty("kinds");
  });

  it("throws FeedServiceError with the service code and message, and a generic error for non-JSON failures", async () => {
    vi.stubGlobal("fetch", async () =>
      Response.json(
        { error: "InvalidRequest", message: "certified-network params must include $type" },
        { status: 400 },
      ),
    );
    const invalid = getNetworkFeed({ viewerDid: VIEWER });
    await expect(invalid).rejects.toMatchObject({
      name: "FeedServiceError",
      status: 400,
      code: "InvalidRequest",
      message: "certified-network params must include $type",
    });
    await expect(invalid).rejects.toBeInstanceOf(FeedServiceError);

    vi.stubGlobal("fetch", async () => new Response("upstream boom", { status: 502 }));
    await expect(getNetworkFeed({ viewerDid: VIEWER })).rejects.toMatchObject({
      name: "FeedServiceError",
      status: 502,
      code: null,
      message: "Feed service returned HTTP 502",
    });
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
    expect(mocks.readPublicRecord).not.toHaveBeenCalled();
    expect(evaluators).toHaveLength(2);
  });

  it("falls back to the owner's PDS when the curated list is missing from the indexer", async () => {
    mocks.getList.mockResolvedValueOnce(null);
    mocks.readPublicRecord.mockResolvedValueOnce({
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
    expect(mocks.readPublicRecord).toHaveBeenCalledWith(TRUSTED_EVALUATORS_URI, undefined);
    expect(dids).toEqual([EVALUATOR, AUTHOR]);
    expect(cacheTag).toHaveBeenCalledWith(tags.list(TRUSTED_EVALUATORS_URI));
    expect(cacheLife).toHaveBeenCalledExactlyOnceWith("public");
  });

  it("retries an empty PDS result promptly for both feed scope and filter cards", async () => {
    mocks.getList.mockResolvedValueOnce(null);
    mocks.readPublicRecord.mockResolvedValueOnce(null);

    expect(await getTrustedEvaluators()).toEqual([]);
    expect(mocks.getActorCards).not.toHaveBeenCalled();
    expect(vi.mocked(cacheLife).mock.calls).toEqual([["seconds"], ["seconds"]]);
  });

  it("asks for a strict read when the caller must know that the PDS failed", async () => {
    mocks.readPublicRecord.mockResolvedValueOnce(null);
    await readTrustedEvaluatorDidsFromPds({ strict: true });
    expect(mocks.readPublicRecord).toHaveBeenCalledWith(TRUSTED_EVALUATORS_URI, { strict: true });
  });

  it("ignores non-account-list records on PDS fallback", async () => {
    mocks.getList.mockResolvedValueOnce(null);
    mocks.readPublicRecord.mockResolvedValueOnce({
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
