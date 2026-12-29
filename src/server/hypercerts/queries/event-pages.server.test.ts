import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  getCommentsBatchQueryOptions,
  getReactionsBatchQueryOptions,
  toEventBatchData,
} from "@/lib/query-keys";

const mocks = vi.hoisted(() => ({
  cacheLife: vi.fn(),
  cacheTag: vi.fn(),
  getList: vi.fn(),
  getActorCards: vi.fn(),
  getRecordTitles: vi.fn(),
  readPublicRecord: vi.fn(),
  logError: vi.fn(),
}));

vi.mock("next/cache", () => ({ cacheLife: mocks.cacheLife, cacheTag: mocks.cacheTag }));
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

import { getProfileFeed, getTimelinePage } from "./event-pages";

const VIEWER = "did:plc:viewer111111111111111111";
const AUTHOR = "did:plc:author222222222222222222";
const SUBJECT = "did:plc:subject33333333333333333";
const SUBJECT_TWO = "did:plc:subject44444444444444444";

const IMG_CID = "bafkreihdwdcefgh4dqkjv67uzcmw7ojee6xedzdetojuzjevtenxquvyku";

const CERT_URI = `at://${AUTHOR}/org.hypercerts.claim.activity/act1`;
const PROJECT_URI = `at://${AUTHOR}/org.hypercerts.collection/proj1`;
const UPDATE_URI = `at://${AUTHOR}/org.hypercerts.context.attachment/upd1`;
const EVALUATION_URI = `at://${AUTHOR}/org.hypercerts.context.evaluation/ev1`;
const MEASUREMENT_URI = `at://${AUTHOR}/org.hypercerts.context.measurement/me1`;
const ENDORSEMENT_URI = `at://${AUTHOR}/app.certified.badge.award/aw1`;

const SORT_AT = "2026-12-01T10:00:00Z";
const DEFINITION_URI = `at://${SUBJECT}/app.certified.badge.definition/sea`;
const TRUSTED_PLATFORM = "did:plc:7ffezlhobzihdt3nbazysgvr";
const RECEIPT_URI = `at://${TRUSTED_PLATFORM}/org.hypercerts.funding.receipt/gift`;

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

const event = (kind: string, uri: string, subject?: unknown, context?: string) =>
  itemView({
    kind,
    uri,
    actor: accountRef(uri.split("/")[2]),
    sortAt: SORT_AT,
    subject,
    context: context ? recordRef(context) : undefined,
  });

const updateItem = itemView({
  kind: "update",
  uri: UPDATE_URI,
  actor: accountRef(AUTHOR),
  subject: recordRef(PROJECT_URI),
  sortAt: SORT_AT,
});

const baseRecords = [
  {
    uri: UPDATE_URI,
    title: "Kelp garden",
    contentType: "update",
    subjects: [PROJECT_URI],
    createdAt: SORT_AT,
  },
  { uri: PROJECT_URI, title: "Restoration" },
];

const engagementRow = {
  uri: UPDATE_URI,
  viewerDid: VIEWER,
  likeCount: 3,
  repostCount: 0,
  replyCount: 1,
  viewerLike: null,
  viewerRepost: null,
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe("public events through Views", () => {
  it("preserves service order and separate same-title events, even beside an incomplete follow", async () => {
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
            sortAt: SORT_AT,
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
    const incoming = `at://${VIEWER}/app.certified.badge.award/incoming`;
    const endorsement = `${DEFINITION_URI}2`;
    vi.stubGlobal("fetch", async () =>
      Response.json({
        feed: [
          event("endorsed", ENDORSEMENT_URI, accountRef(SUBJECT), endorsement),
          event("endorsed-by", incoming, accountRef(AUTHOR), endorsement),
          event("badge", `${incoming}2`, accountRef(AUTHOR), DEFINITION_URI),
          event("awarded", `${ENDORSEMENT_URI}2`, accountRef(VIEWER), DEFINITION_URI),
        ],
        records: [
          { uri: DEFINITION_URI, title: "Steward" },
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
          event("awarded", ENDORSEMENT_URI, recordRef(projectUri), DEFINITION_URI),
          groupView({
            kind: "awarded",
            sortAt: SORT_AT,
            count: 5,
            actors: [{ ref: accountRef(AUTHOR) }],
            subjects: [
              { ref: recordRef(projectUri) },
              { ref: accountRef(VIEWER) },
              { ref: recordRef(CERT_URI) },
            ],
            summary: { uri: `${ENDORSEMENT_URI}2`, context: recordRef(DEFINITION_URI) },
          }),
        ],
        records: [
          { uri: DEFINITION_URI, title: badge.title },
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
    const recorded = `at://${AUTHOR}/org.hypercerts.funding.receipt/recorded`;
    const address = `0x${"a".repeat(40)}`;
    vi.stubGlobal("fetch", async () =>
      Response.json({
        feed: [
          event("gift-received", RECEIPT_URI, accountRef(SUBJECT)),
          event("gift-given", `${RECEIPT_URI}2`, recordRef(PROJECT_URI)),
          event("gift-recorded", recorded),
        ],
        records: [
          ...baseRecords,
          { uri: RECEIPT_URI, amount: "42", currency: "usd", from: { did: SUBJECT } },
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
          event("badge-unanswered", ENDORSEMENT_URI, child, DEFINITION_URI),
          event("gift-received", RECEIPT_URI, accountRef(VIEWER), CERT_URI),
          event("gift-received", `${RECEIPT_URI}2`, accountRef(SUBJECT), PROJECT_URI),
        ],
        records: [
          ...baseRecords,
          { uri: CERT_URI, title: "Survey" },
          { uri: file, title: "Data", contentType: "report" },
          {
            uri: EVALUATION_URI,
            summary: "Assessment",
            evaluators: [{ did: VIEWER }],
            score: { min: "1", max: "10", value: "7" },
          },
          { uri: MEASUREMENT_URI, metric: "area", value: "100", unit: "ha" },
          { uri: DEFINITION_URI, title: "Steward" },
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

  it("requires profile and timeline feeds to be deployed, with no silent fallback to the API", async () => {
    const fetchMock = vi.fn(async () =>
      Response.json({ error: "UnsupportedFeed" }, { status: 400 }),
    );
    vi.stubGlobal("fetch", fetchMock);

    for (const load of [() => getProfileFeed(AUTHOR), () => getTimelinePage(PROJECT_URI)]) {
      await expect(load()).rejects.toMatchObject({ code: "UnsupportedFeed" });
    }
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("shows authored project updates on anonymous profiles without leaking an acting viewer", async () => {
    const calls: unknown[] = [];
    vi.stubGlobal("fetch", async (_: unknown, init: RequestInit) => {
      calls.push(JSON.parse(String(init.body)));
      return Response.json({
        feed: [updateItem],
        records: baseRecords,
        actors: [{ did: AUTHOR, displayName: "Marine project" }],
        engagement: [engagementRow],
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
    vi.stubGlobal("fetch", async () =>
      Response.json({
        feed: [updateItem],
        records: [baseRecords[0], { uri: PROJECT_URI, title: 42 }],
      }),
    );

    expect((await getProfileFeed(AUTHOR)).items).toMatchObject([
      { on: { title: "Project", href: `/${AUTHOR}/project/proj1` } },
    ]);
    await expect(getProfileFeed(SUBJECT)).rejects.toThrow("wrong author");
  });

  it("keeps typed activity images and valid update links when another attachment is malformed", async () => {
    const url = "https://example.org/report.pdf";
    vi.stubGlobal("fetch", async () =>
      Response.json({
        feed: [
          updateItem,
          itemView({ kind: "activity", uri: CERT_URI, actor: accountRef(AUTHOR), sortAt: SORT_AT }),
        ],
        records: [
          {
            ...baseRecords[0],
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
    vi.stubGlobal("fetch", async (_: unknown, init: RequestInit) => {
      expect(JSON.parse(String(init.body))).toMatchObject({
        feedId: "certified-timeline",
        viewerDid: VIEWER,
        params: { subject: PROJECT_URI, includeEngagement: true },
        limit: 10,
      });
      return Response.json({
        feed: [updateItem],
        records: baseRecords,
        engagement: [engagementRow, { ...engagementRow, viewerDid: AUTHOR, uri: CERT_URI }],
      });
    });

    const page = await getTimelinePage(PROJECT_URI, undefined, VIEWER);
    expect(page.items).toMatchObject([{ kind: "update", on: null, update: { uri: UPDATE_URI } }]);
    const seed = toEventBatchData(page.seed);
    expect(seed?.rows.size).toBe(1);
    expect(getCommentsBatchQueryOptions([UPDATE_URI], seed).initialData).toMatchObject({
      counts: { [UPDATE_URI]: 1 },
    });
    expect(getReactionsBatchQueryOptions([UPDATE_URI], seed).initialData).toMatchObject({
      reactions: { [UPDATE_URI]: { like: { count: 3 } } },
    });
    expect(getReactionsBatchQueryOptions([UPDATE_URI, CERT_URI], seed).initialData).toBeUndefined();
  });

  it("scopes fallback batches to the acting viewer when all counts are missing", async () => {
    vi.stubGlobal("fetch", async () => Response.json({ feed: [updateItem], records: baseRecords }));

    const page = await getProfileFeed(AUTHOR, undefined, VIEWER);
    const seed = toEventBatchData(page.seed);
    expect(seed?.actor).toBe(VIEWER);
    expect(seed?.rows.size).toBe(0);
    expect(getReactionsBatchQueryOptions([UPDATE_URI], seed).initialData).toBeUndefined();
    expect(getCommentsBatchQueryOptions([UPDATE_URI], seed).initialData).toBeUndefined();
  });

  it("uses whole-day counts independent of the display cap, and rejects untrusted funding", async () => {
    let recorder = TRUSTED_PLATFORM;
    vi.stubGlobal("fetch", async () =>
      Response.json({
        feed: [
          groupView({
            kind: "gift-received",
            sortAt: SORT_AT,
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
