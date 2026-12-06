import { app, org } from "@hypercerts-org/api";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  apiCall: vi.fn(),
  actorCards: vi.fn(),
  getActorCards: vi.fn(),
  withHandles: vi.fn(),
  resolveRecordTitles: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ cacheTag: vi.fn() }));
vi.mock("./actors", () => ({
  actorCards: mocks.actorCards,
  getActorCards: mocks.getActorCards,
}));
vi.mock("./work", () => ({ resolveRecordTitles: mocks.resolveRecordTitles }));
vi.mock("./client", () => ({
  api: { call: mocks.apiCall },
  chunks: <T>(items: T[], size: number) => {
    const out: T[][] = [];
    for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
    return out;
  },
  LIST_TYPES: ["list:accounts", "list:certs", "list:projects", "list:endorsements"],
  publicData: vi.fn(),
  read: () => ({}),
  withHandles: mocks.withHandles,
}));

const { decodeTrailCursor, encodeTrailCursor, getCombinedWorkspaceTrail, getWorkspaceTrail } =
  await import("./workspace-trail");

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
  mocks.resolveRecordTitles.mockResolvedValue(new Map());
});

describe("workspace trail cursor encoding", () => {
  it("round-trips valid multi-source cursors and rejects malformed or unsafe ones", () => {
    const encoded = encodeTrailCursor({ c: { c: "p2", o: 3 }, k: "done" });
    expect(decodeTrailCursor(encoded)).toEqual({ c: { c: "p2", o: 3 }, k: "done" });

    expect(decodeTrailCursor(undefined)).toBeNull();
    expect(decodeTrailCursor("not-valid-base64-json")).toBeNull();
    expect(decodeTrailCursor(Buffer.from("[]").toString("base64url"))).toBeNull();
    expect(decodeTrailCursor(Buffer.from("{}").toString("base64url"))).toBeNull();
    expect(
      decodeTrailCursor(
        Buffer.from(JSON.stringify({ c: { c: null, o: -1 } })).toString("base64url"),
      ),
    ).toBeNull();
    expect(
      decodeTrailCursor(Buffer.from(JSON.stringify({ c: "invalid" })).toString("base64url")),
    ).toBeNull();
  });
});

describe("getWorkspaceTrail", () => {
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
                description: "Great milestone!",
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
    mocks.resolveRecordTitles.mockResolvedValueOnce(
      new Map([[projectUri, { title: "Coral Restoration", href: `/${peerDid}/project/proj1` }]]),
    );

    const page = await getWorkspaceTrail(userDid);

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

    const first = await getWorkspaceTrail(userDid);
    expect(first.items).toHaveLength(25);
    expect(first.cursor).not.toBeNull();

    const second = await getWorkspaceTrail(userDid, first.cursor ?? undefined);
    expect(second.items).toHaveLength(5);
    expect(second.cursor).toBeNull();

    const keys = [...first.items, ...second.items].map((item) => item.key);
    expect(new Set(keys).size).toBe(30);
    expect(keys[0]).toBe(`at://${userDid}/org.hypercerts.collection/p1-0`);
    expect(keys[29]).toBe(`at://${userDid}/org.hypercerts.collection/p2-9`);
  });
});

describe("getCombinedWorkspaceTrail", () => {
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

    const page = await getCombinedWorkspaceTrail(userDid, [groupDid]);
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
    mocks.resolveRecordTitles.mockResolvedValueOnce(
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

    const page = await getWorkspaceTrail(userDid);
    expect(page.items[0]?.imageUrl).toBe("https://cdn.example/proj-own.jpg");
    expect(page.items[1]?.imageUrl).toBe("https://cdn.example/proj.jpg");
  });
});
