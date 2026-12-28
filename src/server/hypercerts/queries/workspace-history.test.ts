import { app, org } from "@hypercerts-org/api";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  apiCall: vi.fn(),
  actorCards: vi.fn(),
  getActorCards: vi.fn(),
  withHandles: vi.fn(),
  getRecordTitles: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ cacheLife: vi.fn(), cacheTag: vi.fn() }));
vi.mock("./actors", () => ({
  actorCards: mocks.actorCards,
  getActorCards: mocks.getActorCards,
}));
vi.mock("./record-titles", () => ({ getRecordTitles: mocks.getRecordTitles }));
vi.mock("./client", () => ({
  api: { call: mocks.apiCall },
  chunks: <T>(items: T[], size: number) => {
    const out: T[][] = [];
    for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
    return out;
  },
  LIST_TYPES: ["list:accounts", "list:certs", "list:projects", "list:endorsements"],
  requestOptions: () => ({}),
  withHandles: mocks.withHandles,
}));

const {
  decodeHistoryCursor,
  encodeHistoryCursor,
  getCombinedWorkspaceHistory,
  getWorkspaceHistory,
} = await import("./workspace-history");

const userDid = "did:plc:user11111111111111111111";
const peerDid = "did:plc:peer22222222222222222222";
const projectUri = `at://${peerDid}/org.hypercerts.collection/proj1`;
const updateUri = `at://${peerDid}/org.hypercerts.context.attachment/upd1`;
const activityUri = `at://${userDid}/org.hypercerts.claim.activity/act1`;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.actorCards.mockResolvedValue(new Map());
  mocks.getActorCards.mockResolvedValue([]);
  mocks.withHandles.mockImplementation(async (actors: unknown[]) => actors);
  mocks.getRecordTitles.mockResolvedValue(new Map());
});

describe("workspace history cursor encoding", () => {
  it("round-trips valid multi-source cursors and rejects malformed or unsafe ones", () => {
    const encoded = encodeHistoryCursor({ c: { c: "p2", o: 3 }, k: "done" });
    expect(decodeHistoryCursor(encoded)).toEqual({ c: { c: "p2", o: 3 }, k: "done" });

    expect(decodeHistoryCursor(undefined)).toBeNull();
    expect(decodeHistoryCursor("not-valid-base64-json")).toBeNull();
    expect(decodeHistoryCursor(Buffer.from("[]").toString("base64url"))).toBeNull();
    expect(decodeHistoryCursor(Buffer.from("{}").toString("base64url"))).toBeNull();
    expect(
      decodeHistoryCursor(
        Buffer.from(JSON.stringify({ c: { c: null, o: -1 } })).toString("base64url"),
      ),
    ).toBeNull();
    expect(
      decodeHistoryCursor(Buffer.from(JSON.stringify({ c: "invalid" })).toString("base64url")),
    ).toBeNull();
    expect(
      decodeHistoryCursor(
        Buffer.from(JSON.stringify({ c: { c: null, o: 1001 } })).toString("base64url"),
      ),
    ).toBeNull();
    expect(
      decodeHistoryCursor(
        Buffer.from(JSON.stringify({ c: { c: "x".repeat(600), o: 0 } })).toString("base64url"),
      ),
    ).toBeNull();
    expect(decodeHistoryCursor("a".repeat(5000))).toBeNull();
  });
});

describe("getWorkspaceHistory", () => {
  it("merges heterogeneous author actions newest-first and hydrates nested update targets", async () => {
    mocks.apiCall.mockImplementation(async (endpoint: unknown, params: Record<string, unknown>) => {
      if (endpoint === org.hypercerts.claim.listActivities) {
        return {
          activities: [
            {
              uri: activityUri,
              record: { title: "Reef survey", createdAt: "2026-12-02T10:00:00Z" },
            },
          ],
        };
      }
      if (endpoint === org.hypercerts.collection.listCollections) {
        return {
          collections: [
            {
              uri: `at://${userDid}/org.hypercerts.collection/list1`,
              record: {
                title: "Favorite projects",
                type: "list:projects",
                createdAt: "2026-12-01T08:00:00Z",
              },
            },
          ],
        };
      }
      if (endpoint === org.hypercerts.context.listAttachments) {
        if (params.uris) {
          return {
            attachments: [
              {
                uri: updateUri,
                record: {
                  title: "Q4 progress",
                  contentType: "update",
                  subjects: [{ uri: projectUri }],
                },
              },
            ],
          };
        }
        return {
          attachments: [
            {
              uri: `at://${userDid}/org.hypercerts.context.attachment/com1`,
              record: {
                title: "Comment",
                contentType: "comment",
                description: {
                  $type: "org.hypercerts.defs#descriptionString",
                  value: "Great milestone!",
                },
                subjects: [{ uri: updateUri }],
                createdAt: "2026-12-02T12:00:00Z",
              },
            },
            {
              uri: `at://${userDid}/org.hypercerts.context.attachment/actupd1`,
              record: {
                title: "Activity progress",
                contentType: "update",
                subjects: [{ uri: activityUri }],
                createdAt: "2026-12-02T10:30:00Z",
              },
            },
            {
              uri: `at://${userDid}/org.hypercerts.context.attachment/projupd1`,
              record: {
                title: "Project milestone",
                contentType: "update",
                subjects: [{ uri: projectUri }],
                createdAt: "2026-12-02T10:00:00Z",
              },
            },
          ],
        };
      }
      if (endpoint === app.certified.feed.getActorLikes) {
        return {
          likes: [
            {
              uri: `at://${userDid}/app.certified.feed.like/l1`,
              record: {
                subject: { uri: updateUri },
                createdAt: "2026-12-02T11:00:00Z",
              },
            },
          ],
        };
      }
      if (endpoint === app.certified.badge.listBadgeAwards) {
        return {
          badgeAwards: [
            {
              uri: `at://${userDid}/app.certified.badge.award/end1`,
              record: {
                subject: { did: peerDid },
                note: "Trusted partner",
                createdAt: "2026-12-02T09:00:00Z",
              },
              badge: {
                uri: `at://${userDid}/app.certified.badge.definition/def1`,
                record: { badgeType: "endorsement", title: "Endorsement" },
              },
            },
          ],
        };
      }
      if (endpoint === org.hypercerts.context.listEvaluations) return { evaluations: [] };
      if (endpoint === org.hypercerts.context.listMeasurements) return { measurements: [] };
      if (endpoint === app.certified.graph.listActorFollowing) {
        return {
          following: [
            {
              did: peerDid,
              follow: {
                uri: `at://${userDid}/app.certified.graph.follow/f1`,
                record: { createdAt: "2026-12-01T12:00:00Z" },
              },
              profile: { displayName: "Peer Org" },
            },
          ],
        };
      }
      if (endpoint === app.certified.graph.listEntityFollowing) return { entities: [] };
      throw new Error("Unexpected API call");
    });

    mocks.actorCards.mockResolvedValueOnce(
      new Map([
        [peerDid, { did: peerDid, handle: "peer.org", displayName: "Peer Org", avatarUrl: null }],
      ]),
    );
    mocks.withHandles.mockResolvedValueOnce([
      { did: peerDid, handle: "peer.org", displayName: "Peer Org", avatarUrl: null },
    ]);
    mocks.getRecordTitles.mockResolvedValueOnce(
      new Map([[projectUri, { title: "Coral Restoration", href: `/${peerDid}/project/proj1` }]]),
    );

    const page = await getWorkspaceHistory(userDid);

    expect(page.cursor).toBeNull();
    // Activity creation and updates posted to an activity are omitted; project updates stay.
    expect(page.items.map((item) => item.kind)).toEqual([
      "comment",
      "like",
      "update",
      "endorsement",
      "follow",
      "list",
    ]);
    expect(page.items[2]).toMatchObject({
      kind: "update",
      action: "Posted update on",
      target: { label: "Coral Restoration", href: `/${peerDid}/project/proj1` },
    });

    // Comment and like on an update both link to the update and carry its parent project context.
    expect(page.items[0]).toMatchObject({
      kind: "comment",
      action: "Commented on",
      target: { label: "Q4 progress", href: `/${peerDid}/project/proj1` },
      context: { label: "Coral Restoration", href: `/${peerDid}/project/proj1` },
      snippet: "Great milestone!",
    });
    expect(page.items[1]).toMatchObject({
      kind: "like",
      action: "Liked",
      target: { label: "Q4 progress", href: `/${peerDid}/project/proj1` },
      context: { label: "Coral Restoration", href: `/${peerDid}/project/proj1` },
    });
    expect(page.items[3]).toMatchObject({
      kind: "endorsement",
      action: "Endorsed",
      target: { label: "Peer Org", href: "/peer.org" },
      snippet: "Trusted partner",
    });
    expect(page.items[5]).toMatchObject({
      kind: "list",
      action: "Created list",
      target: { label: "Favorite projects", href: `/${userDid}/workspace/lists/list1` },
    });
  });

  it("words and links every kind of event exactly", async () => {
    const at = (minute: number) => new Date(Date.UTC(2026, 11, 3, 12, 59 - minute)).toISOString();
    const evaluatedUri = `at://${peerDid}/org.hypercerts.claim.activity/eval1`;
    const followedProjectUri = `at://${peerDid}/org.hypercerts.collection/fp1`;
    const goneUri = `at://${peerDid}/org.hypercerts.claim.activity/gone`;
    const badgeUri = `at://${userDid}/app.certified.badge.definition/b1`;
    const badgeIcon = "bafkreie4co62vc6zxwzeiwrlzpupc6f3iaprdvz3q3zcszb6rugrpvgxzu";

    mocks.apiCall.mockImplementation(async (endpoint: unknown, params: Record<string, unknown>) => {
      if (endpoint === org.hypercerts.claim.listActivities) {
        return { activities: [{ uri: activityUri, record: { title: "", createdAt: at(0) } }] };
      }
      if (endpoint === org.hypercerts.collection.listCollections) {
        return {
          collections: [
            {
              uri: `at://${userDid}/org.hypercerts.collection/prj1`,
              record: { title: "Mangroves", type: "project", createdAt: at(1) },
            },
            {
              uri: `at://${userDid}/org.hypercerts.collection/lst1`,
              record: { type: "list:accounts", createdAt: at(2) },
            },
          ],
        };
      }
      if (endpoint === org.hypercerts.context.listAttachments) {
        if (params.uris) return { attachments: [] };
        return {
          attachments: [
            {
              uri: `at://${userDid}/org.hypercerts.context.attachment/u1`,
              record: {
                title: "Planting done",
                contentType: "update",
                shortDescription: "All 500 trees",
                subjects: [{ uri: projectUri }],
                createdAt: at(3),
              },
            },
            {
              uri: `at://${userDid}/org.hypercerts.context.attachment/u2`,
              record: { title: "Loose update", contentType: "update", createdAt: at(4) },
            },
            {
              uri: `at://${userDid}/org.hypercerts.context.attachment/c1`,
              record: {
                title: "Comment",
                contentType: "comment",
                description: {
                  $type: "org.hypercerts.defs#descriptionString",
                  value: "  Lovely   work  ",
                },
                createdAt: at(5),
              },
            },
            {
              uri: `at://${userDid}/org.hypercerts.context.attachment/r1`,
              record: {
                title: "Field report",
                contentType: "field_report",
                subjects: [{ uri: projectUri }],
                createdAt: at(6),
              },
            },
            {
              uri: `at://${userDid}/org.hypercerts.context.attachment/r2`,
              record: { title: "", contentType: "", createdAt: at(7) },
            },
          ],
        };
      }
      if (endpoint === app.certified.feed.getActorLikes) {
        return {
          likes: [
            {
              uri: `at://${userDid}/app.certified.feed.like/l1`,
              record: { subject: { uri: projectUri }, createdAt: at(8) },
            },
            {
              uri: `at://${userDid}/app.certified.feed.like/l2`,
              record: { subject: { uri: goneUri }, createdAt: at(9) },
            },
          ],
        };
      }
      if (endpoint === app.certified.badge.listBadgeAwards) {
        return {
          badgeAwards: [
            {
              uri: `at://${userDid}/app.certified.badge.award/e1`,
              record: {
                subject: { $type: "com.atproto.repo.strongRef", uri: projectUri },
                createdAt: at(10),
              },
              badge: { uri: badgeUri, record: { badgeType: "endorsement", title: "Endorsement" } },
            },
            {
              uri: `at://${userDid}/app.certified.badge.award/e2`,
              record: {
                subject: { $type: "com.atproto.repo.strongRef", uri: goneUri },
                note: "Solid",
                createdAt: at(11),
              },
              badge: { uri: badgeUri, record: { badgeType: "endorsement", title: "Endorsement" } },
            },
            {
              uri: `at://${userDid}/app.certified.badge.award/a1`,
              record: { subject: { did: peerDid }, createdAt: at(12) },
              badge: {
                uri: badgeUri,
                record: {
                  badgeType: "recognition",
                  title: "Reef Guardian",
                  icon: { ref: badgeIcon },
                },
              },
            },
            {
              uri: `at://${userDid}/app.certified.badge.award/a2`,
              record: { subject: { did: "did:plc:unknown" }, createdAt: at(13) },
              badge: null,
            },
          ],
        };
      }
      if (endpoint === org.hypercerts.context.listEvaluations) {
        return {
          evaluations: [
            {
              uri: `at://${userDid}/org.hypercerts.context.evaluation/v1`,
              record: {
                subject: { uri: evaluatedUri },
                summary: "Sound method",
                createdAt: at(14),
              },
            },
            {
              uri: `at://${userDid}/org.hypercerts.context.evaluation/v2`,
              record: { createdAt: at(15) },
            },
          ],
        };
      }
      if (endpoint === org.hypercerts.context.listMeasurements) {
        return {
          measurements: [
            {
              uri: `at://${userDid}/org.hypercerts.context.measurement/m1`,
              record: {
                metric: "area_restored",
                value: "25",
                unit: "ha",
                subjects: [{ uri: projectUri }],
                createdAt: at(16),
              },
            },
            {
              uri: `at://${userDid}/org.hypercerts.context.measurement/m2`,
              record: { metric: "trees", value: "500", createdAt: at(17) },
            },
          ],
        };
      }
      if (endpoint === app.certified.graph.listActorFollowing) {
        return {
          following: [
            {
              did: peerDid,
              follow: {
                uri: `at://${userDid}/app.certified.graph.follow/f1`,
                record: { createdAt: at(18) },
              },
              profile: { record: { displayName: "Peer Org" } },
              organization: null,
            },
          ],
        };
      }
      if (endpoint === app.certified.graph.listEntityFollowing) {
        return {
          entities: [
            {
              uri: followedProjectUri,
              entity: null,
              follow: {
                uri: `at://${userDid}/app.certified.graph.entityFollow/pf1`,
                record: { createdAt: at(19) },
              },
            },
            {
              uri: goneUri,
              entity: null,
              follow: {
                uri: `at://${userDid}/app.certified.graph.entityFollow/pf2`,
                record: { createdAt: at(20) },
              },
            },
          ],
        };
      }
      throw new Error("Unexpected API call");
    });
    const peer = { did: peerDid, handle: "peer.org", displayName: "Peer Org", avatarUrl: null };
    mocks.actorCards.mockResolvedValueOnce(new Map([[peerDid, peer]]));
    mocks.withHandles.mockResolvedValueOnce([peer]);
    mocks.getRecordTitles.mockResolvedValueOnce(
      new Map([
        [
          projectUri,
          { title: "Coral Restoration", href: `/${peerDid}/project/proj1`, imageUrl: null },
        ],
        [
          evaluatedUri,
          { title: "Reef survey", href: `/${peerDid}/activity/eval1`, imageUrl: null },
        ],
        [
          followedProjectUri,
          { title: "Kelp Forests", href: `/${peerDid}/project/fp1`, imageUrl: null },
        ],
      ]),
    );

    const page = await getWorkspaceHistory(userDid);

    expect(page.cursor).toBeNull();
    // A badge shows its own icon.
    expect(page.items.find((item) => item.target?.label === "Reef Guardian")?.imageUrl).toBe(
      `https://cdn.bsky.app/img/avatar_thumbnail/plain/${userDid}/${badgeIcon}@jpeg`,
    );
    expect(page.items.map(({ key, time, imageUrl: _imageUrl, ...item }) => item)).toEqual([
      {
        kind: "project",
        action: "Started project",
        target: { label: "Mangroves", href: `/${userDid}/project/prj1` },
        context: null,
        snippet: null,
        dateLabel: "3 Dec 2026",
      },
      {
        kind: "list",
        action: "Created list",
        target: { label: "Untitled list", href: `/${userDid}/workspace/lists/lst1` },
        context: null,
        snippet: null,
        dateLabel: "3 Dec 2026",
      },
      {
        kind: "update",
        action: "Posted update on",
        target: { label: "Coral Restoration", href: `/${peerDid}/project/proj1` },
        context: null,
        snippet: "Planting done",
        dateLabel: "3 Dec 2026",
      },
      {
        kind: "update",
        action: "Posted update",
        target: null,
        context: null,
        snippet: "Loose update",
        dateLabel: "3 Dec 2026",
      },
      {
        kind: "comment",
        action: "Commented",
        target: null,
        context: null,
        snippet: "Lovely work",
        dateLabel: "3 Dec 2026",
      },
      {
        kind: "attachment",
        action: "Added field report on",
        target: { label: "Coral Restoration", href: `/${peerDid}/project/proj1` },
        context: null,
        snippet: "Field report",
        dateLabel: "3 Dec 2026",
      },
      {
        kind: "attachment",
        action: "Added attachment",
        target: null,
        context: null,
        snippet: "Untitled",
        dateLabel: "3 Dec 2026",
      },
      {
        kind: "like",
        action: "Liked",
        target: { label: "Coral Restoration", href: `/${peerDid}/project/proj1` },
        context: null,
        snippet: null,
        dateLabel: "3 Dec 2026",
      },
      {
        kind: "like",
        action: "Liked a record",
        target: null,
        context: null,
        snippet: null,
        dateLabel: "3 Dec 2026",
      },
      {
        kind: "endorsement",
        action: "Endorsed",
        target: { label: "Coral Restoration", href: `/${peerDid}/project/proj1` },
        context: null,
        snippet: null,
        dateLabel: "3 Dec 2026",
      },
      {
        kind: "endorsement",
        action: "Endorsed a record",
        target: null,
        context: null,
        snippet: "Solid",
        dateLabel: "3 Dec 2026",
      },
      {
        kind: "badge",
        action: "Awarded badge",
        target: { label: "Reef Guardian", href: `/${userDid}/badge/b1` },
        context: { label: "Peer Org", href: "/peer.org" },
        snippet: null,
        dateLabel: "3 Dec 2026",
      },
      {
        kind: "badge",
        action: "Awarded badge",
        target: null,
        context: null,
        snippet: null,
        dateLabel: "3 Dec 2026",
      },
      {
        kind: "evaluation",
        action: "Evaluated",
        target: { label: "Reef survey", href: `/${peerDid}/activity/eval1` },
        context: null,
        snippet: "Sound method",
        dateLabel: "3 Dec 2026",
      },
      {
        kind: "evaluation",
        action: "Evaluated a record",
        target: null,
        context: null,
        snippet: null,
        dateLabel: "3 Dec 2026",
      },
      {
        kind: "measurement",
        action: "Recorded measurement on",
        target: { label: "Coral Restoration", href: `/${peerDid}/project/proj1` },
        context: null,
        snippet: "Area restored: 25 ha",
        dateLabel: "3 Dec 2026",
      },
      {
        kind: "measurement",
        action: "Recorded measurement",
        target: null,
        context: null,
        snippet: "Trees: 500",
        dateLabel: "3 Dec 2026",
      },
      {
        kind: "follow",
        action: "Followed",
        target: { label: "Peer Org", href: "/peer.org" },
        context: null,
        snippet: null,
        dateLabel: "3 Dec 2026",
      },
      {
        kind: "follow",
        action: "Followed project",
        target: { label: "Kelp Forests", href: `/${peerDid}/project/fp1` },
        context: null,
        snippet: null,
        dateLabel: "3 Dec 2026",
      },
      {
        kind: "follow",
        action: "Followed a project",
        target: null,
        context: null,
        snippet: null,
        dateLabel: "3 Dec 2026",
      },
    ]);
  });

  it("paginates across 25-item pages without duplicating or dropping events", async () => {
    const page1Projects = Array.from({ length: 20 }, (_, i) => ({
      uri: `at://${userDid}/org.hypercerts.collection/p1-${i}`,
      record: {
        title: `Project ${i}`,
        type: "project",
        createdAt: new Date(Date.UTC(2026, 11, 2, 12, 0, 59 - i)).toISOString(),
      },
    }));
    const page2Projects = Array.from({ length: 10 }, (_, i) => ({
      uri: `at://${userDid}/org.hypercerts.collection/p2-${i}`,
      record: {
        title: `Older project ${i}`,
        type: "project",
        createdAt: new Date(Date.UTC(2026, 11, 1, 12, 0, 59 - i)).toISOString(),
      },
    }));

    mocks.apiCall.mockImplementation(async (endpoint: unknown, params: Record<string, unknown>) => {
      if (endpoint === org.hypercerts.collection.listCollections) {
        if (!params.cursor) return { collections: page1Projects, cursor: "proj-p2" };
        if (params.cursor === "proj-p2") return { collections: page2Projects };
      }
      if (endpoint === org.hypercerts.context.listAttachments) return { attachments: [] };
      if (endpoint === app.certified.feed.getActorLikes) return { likes: [] };
      if (endpoint === app.certified.badge.listBadgeAwards) return { badgeAwards: [] };
      if (endpoint === org.hypercerts.context.listEvaluations) return { evaluations: [] };
      if (endpoint === org.hypercerts.context.listMeasurements) return { measurements: [] };
      if (endpoint === app.certified.graph.listActorFollowing) return { following: [] };
      if (endpoint === app.certified.graph.listEntityFollowing) return { entities: [] };
      throw new Error("Unexpected API call");
    });

    const first = await getWorkspaceHistory(userDid);
    expect(first.items).toHaveLength(25);
    expect(first.cursor).not.toBeNull();

    const second = await getWorkspaceHistory(userDid, first.cursor ?? undefined);
    expect(second.items).toHaveLength(5);
    expect(second.cursor).toBeNull();

    const keys = [...first.items, ...second.items].map((item) => item.key);
    expect(new Set(keys).size).toBe(30);
    expect(keys[0]).toBe(`at://${userDid}/org.hypercerts.collection/p1-0`);
    expect(keys[29]).toBe(`at://${userDid}/org.hypercerts.collection/p2-9`);
  });
});

describe("getCombinedWorkspaceHistory", () => {
  it("merges user and group activity newest-first and attributes every entry to who did it", async () => {
    const groupDid = "did:plc:group1111111111111111111";
    mocks.getActorCards.mockResolvedValue([
      {
        did: userDid,
        handle: "alice.org",
        displayName: "Alice",
        description: null,
        avatarUrl: null,
        isOrganization: false,
      },
      {
        did: groupDid,
        handle: "forest.org",
        displayName: "Forest Group",
        description: null,
        avatarUrl: null,
        isOrganization: true,
      },
    ]);

    mocks.apiCall.mockImplementation(async (endpoint: unknown, params: Record<string, unknown>) => {
      const author = (params.authors as string[] | undefined)?.[0];
      if (endpoint === org.hypercerts.collection.listCollections) {
        if (author === userDid) {
          return {
            collections: [
              {
                uri: `at://${userDid}/org.hypercerts.collection/u1`,
                record: {
                  title: "Personal work",
                  type: "project",
                  createdAt: "2026-12-02T10:00:00.000Z",
                },
              },
            ],
          };
        }
        if (author === groupDid) {
          return {
            collections: [
              {
                uri: `at://${groupDid}/org.hypercerts.collection/g1`,
                record: {
                  title: "Group work",
                  type: "project",
                  createdAt: "2026-12-02T11:00:00.000Z",
                },
              },
            ],
          };
        }
      }
      if (endpoint === org.hypercerts.context.listAttachments) return { attachments: [] };
      if (endpoint === app.certified.feed.getActorLikes) return { likes: [] };
      if (endpoint === app.certified.badge.listBadgeAwards) return { badgeAwards: [] };
      if (endpoint === org.hypercerts.context.listEvaluations) return { evaluations: [] };
      if (endpoint === org.hypercerts.context.listMeasurements) return { measurements: [] };
      if (endpoint === app.certified.graph.listActorFollowing) return { following: [] };
      if (endpoint === app.certified.graph.listEntityFollowing) return { entities: [] };
      throw new Error("Unexpected API call");
    });

    const page = await getCombinedWorkspaceHistory(userDid, [groupDid]);
    expect(page.items).toHaveLength(2);
    expect(page.items[0]).toMatchObject({
      kind: "project",
      actor: { label: "Forest Group", href: "/forest.org" },
      target: { label: "Group work" },
      imageUrl: null,
    });
    expect(page.items[1]).toMatchObject({
      kind: "project",
      actor: { label: "Alice", href: "/alice.org" },
      target: { label: "Personal work" },
      imageUrl: null,
    });
    expect(page.cursor).toBeNull();
  });

  it("populates imageUrl from published projects and referenced records", async () => {
    mocks.getRecordTitles.mockResolvedValueOnce(
      new Map([
        [
          `at://${peerDid}/org.hypercerts.collection/proj1`,
          {
            title: "Coral Restoration",
            href: `/${peerDid}/project/proj1`,
            imageUrl: "https://cdn.example/proj.jpg",
          },
        ],
      ]),
    );
    mocks.apiCall.mockImplementation(async (endpoint: unknown) => {
      if (endpoint === org.hypercerts.collection.listCollections) {
        return {
          collections: [
            {
              uri: `at://${userDid}/org.hypercerts.collection/p1`,
              record: {
                title: "Seed planting",
                type: "project",
                createdAt: "2026-12-02T12:00:00.000Z",
                avatar: {
                  $type: "org.hypercerts.defs#uri",
                  uri: "https://cdn.example/proj-own.jpg",
                },
              },
            },
          ],
        };
      }
      if (endpoint === org.hypercerts.context.listAttachments) return { attachments: [] };
      if (endpoint === app.certified.feed.getActorLikes) {
        return {
          likes: [
            {
              uri: `at://${userDid}/app.certified.feed.like/k1`,
              record: {
                createdAt: "2026-12-02T11:00:00.000Z",
                subject: { uri: `at://${peerDid}/org.hypercerts.collection/proj1` },
              },
            },
          ],
        };
      }
      if (endpoint === app.certified.badge.listBadgeAwards) return { badgeAwards: [] };
      if (endpoint === org.hypercerts.context.listEvaluations) return { evaluations: [] };
      if (endpoint === org.hypercerts.context.listMeasurements) return { measurements: [] };
      if (endpoint === app.certified.graph.listActorFollowing) return { following: [] };
      if (endpoint === app.certified.graph.listEntityFollowing) return { entities: [] };
      throw new Error("Unexpected API call");
    });

    const page = await getWorkspaceHistory(userDid);
    expect(page.items[0]?.imageUrl).toBe("https://cdn.example/proj-own.jpg");
    expect(page.items[1]?.imageUrl).toBe("https://cdn.example/proj.jpg");
  });
});
