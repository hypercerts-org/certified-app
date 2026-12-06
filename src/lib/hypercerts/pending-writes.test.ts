import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { RichText } from "@/lib/rich-text";
import type { Attachment, ListCard, ProjectCard } from "./views";

const hashes = new Map<string, Map<string, string>>();
const hGetAllSpy = vi.fn();
const multiExecSpy = vi.fn();

const readHash = (key: string) => {
  const map = hashes.get(key);
  return map ? Object.fromEntries(map.entries()) : {};
};

const fakeValkey = {
  async hGetAll(key: string) {
    hGetAllSpy(key);
    return readHash(key);
  },
  multi() {
    const keys: string[] = [];
    const chain = {
      hGetAll(key: string) {
        keys.push(key);
        return chain;
      },
      async exec() {
        multiExecSpy(keys);
        return keys.map(readHash);
      },
    };
    return chain;
  },
  async hSet(key: string, field: string, value: string) {
    let map = hashes.get(key);
    if (!map) {
      map = new Map();
      hashes.set(key, map);
    }
    map.set(field, value);
    return 1;
  },
  async hDel(key: string, fields: string | string[]) {
    const map = hashes.get(key);
    if (!map) return 0;
    const list = Array.isArray(fields) ? fields : [fields];
    let deleted = 0;
    for (const f of list) {
      if (map.delete(f)) deleted++;
    }
    return deleted;
  },
  async expire() {
    return 1;
  },
};

vi.mock("@/lib/auth/valkey", () => ({
  store: async <T>(fn: (valkey: typeof fakeValkey) => Promise<T>) => fn(fakeValkey),
  storeKey: (suffix: string) => `test:${suffix}`,
}));

vi.mock("@/lib/log", () => ({ logError: vi.fn() }));

const {
  countPendingBadgeDefsDelta,
  countPendingProjectsDelta,
  findPendingList,
  mergePendingEndorsementCounts,
  mergePendingFollowCounts,
  mergePendingLists,
  mergePendingTimelineUpdates,
  readPendingProjectEdit,
  readPendingStatsSnapshot,
  recordPendingBadgeDef,
  recordPendingFollow,
  recordPendingList,
  recordPendingListDelete,
  recordPendingProject,
  recordPendingProjectEdit,
  recordPendingUpdate,
} = await import("./pending-writes");

const REPO = "did:plc:aaaaaaaaaaaaaaaaaaaaaaaa";
const PROJECT_URI = `at://${REPO}/org.hypercerts.collection/proj1`;

const rich = (text: string): RichText => [{ kind: "paragraph", spans: [{ text }] }];

const prevValkeyUrl = process.env.VALKEY_URL;

beforeAll(() => {
  process.env.VALKEY_URL = "redis://127.0.0.1:6379";
});

afterAll(() => {
  if (prevValkeyUrl === undefined) delete process.env.VALKEY_URL;
  else process.env.VALKEY_URL = prevValkeyUrl;
});

beforeEach(() => {
  hashes.clear();
  hGetAllSpy.mockClear();
  multiExecSpy.mockClear();
});

describe("pending-writes overlay", () => {
  it("keeps a description-only project edit pending until the indexed description matches", async () => {
    const newBody = rich("Updated project description");
    await recordPendingProjectEdit(PROJECT_URI, {
      title: "Forest",
      summary: "Short",
      description: newBody,
    });

    // Indexed copy still has the old description -> pending edit must remain active.
    const stillPending = await readPendingProjectEdit(PROJECT_URI, {
      title: "Forest",
      summary: "Short",
      description: rich("Old description"),
    });
    expect(stillPending).toMatchObject({
      hasPending: true,
      edit: { title: "Forest", description: newBody },
    });

    // Once indexer returns the new description -> overlay prunes itself.
    const pruned = await readPendingProjectEdit(PROJECT_URI, {
      title: "Forest",
      summary: "Short",
      description: newBody,
    });
    expect(pruned).toEqual({ edit: null, hasPending: false });
  });

  it("keeps a body-only update edit pending until indexed body matches", async () => {
    const updateUri = `at://${REPO}/org.hypercerts.context.attachment/upd1`;
    const baseAttachment: Attachment = {
      uri: updateUri,
      subjects: [PROJECT_URI],
      author: {
        did: REPO,
        handle: "alice.certified.one",
        displayName: "Alice",
        description: null,
        avatarUrl: null,
        isOrganization: false,
      },
      time: 1000,
      kind: "update",
      title: "Milestone",
      date: "Dec 6, 2026",
      body: rich("Old body"),
      files: [],
    };
    await recordPendingUpdate(PROJECT_URI, {
      ...baseAttachment,
      body: rich("New body"),
    });

    const first = await mergePendingTimelineUpdates(PROJECT_URI, [
      { kind: "update", key: updateUri, time: 1000, on: null, update: baseAttachment },
    ]);
    expect(first.hasPending).toBe(true);
    expect(first.items[0].kind === "update" && first.items[0].update.body).toEqual(
      rich("New body"),
    );

    // Once indexed body catches up, overlay prunes itself.
    const second = await mergePendingTimelineUpdates(PROJECT_URI, [
      {
        kind: "update",
        key: updateUri,
        time: 1000,
        on: null,
        update: { ...baseAttachment, body: rich("New body") },
      },
    ]);
    expect(second.hasPending).toBe(false);
  });

  it("findPendingList is read-only and does not prune pending deletes in the same bucket", async () => {
    const keptList: ListCard = {
      uri: `at://${REPO}/org.hypercerts.collection/l1`,
      rkey: "l1",
      title: "New List",
      summary: null,
      kind: "Accounts",
      itemCount: 0,
    };
    const deletedUri = `at://${REPO}/org.hypercerts.collection/l2`;
    await recordPendingList(REPO, keptList);
    await recordPendingListDelete(REPO, deletedUri);

    const found = await findPendingList(REPO, "l1");
    expect(found?.title).toBe("New List");

    // Pending delete for l2 must still suppress l2 when the lists index renders.
    const merged = await mergePendingLists(REPO, [
      { ...keptList, uri: deletedUri, rkey: "l2", title: "Deleted List" },
    ]);
    expect(merged.items.map((l) => l.rkey)).toEqual(["l1"]);
  });

  it("countPendingProjectsDelta skips projects already present in indexedUris", async () => {
    const project: ProjectCard = {
      uri: PROJECT_URI,
      rkey: "proj1",
      authorDid: REPO,
      title: "Solar",
      summary: null,
      activityCount: 1,
      activityUris: [],
      imageUrl: null,
      avatarUrl: null,
      location: null,
      point: null,
      createdAt: "Dec 6, 2026",
      createdAtIso: "2026-12-06T00:00:00.000Z",
    };
    await recordPendingProject(REPO, project);

    expect(await countPendingProjectsDelta(REPO, new Set())).toBe(1);
    expect(await countPendingProjectsDelta(REPO, new Set([PROJECT_URI]))).toBe(0);
  });

  it("readPendingStatsSnapshot batches all 5 stats buckets into one pipeline and reuses preloaded maps without extra reads", async () => {
    const project: ProjectCard = {
      uri: PROJECT_URI,
      rkey: "proj1",
      authorDid: REPO,
      title: "Solar",
      summary: null,
      activityCount: 0,
      activityUris: [],
      imageUrl: null,
      avatarUrl: null,
      location: null,
      point: null,
      createdAt: "Dec 6, 2026",
      createdAtIso: "2026-12-06T00:00:00.000Z",
    };
    await recordPendingProject(REPO, project);
    await recordPendingBadgeDef(REPO, {
      uri: `at://${REPO}/app.certified.badge.definition/b1`,
      ownerDid: REPO,
      rkey: "b1",
      title: "Guardian",
      type: "recognition",
      description: null,
      iconUrl: null,
      issuer: {
        did: REPO,
        handle: "alice.certified.one",
        displayName: "Alice",
        description: null,
        avatarUrl: null,
        isOrganization: false,
      },
      allowedIssuers: [REPO],
      holders: 0,
    });
    await recordPendingFollow(
      REPO,
      "project",
      PROJECT_URI,
      `at://${REPO}/app.certified.graph.entityFollow/f1`,
    );

    hGetAllSpy.mockClear();
    multiExecSpy.mockClear();

    const snapshot = await readPendingStatsSnapshot(REPO);
    expect(multiExecSpy).toHaveBeenCalledTimes(1);
    expect(hGetAllSpy).not.toHaveBeenCalled();

    expect(await countPendingProjectsDelta(REPO, new Set(), snapshot.projects)).toBe(1);
    expect(await countPendingBadgeDefsDelta(REPO, new Set(), snapshot.badgeDefs)).toBe(1);
    expect(
      await mergePendingEndorsementCounts(
        REPO,
        { receivedCount: 2, hiddenCount: 0, given: 1 },
        [],
        [],
        snapshot,
      ),
    ).toEqual({ receivedCount: 2, hiddenCount: 0, given: 1, hasPending: false });
    expect(
      await mergePendingFollowCounts(
        REPO,
        {
          followers: 3,
          following: 4,
          followingAccounts: 2,
          followingProjects: 2,
          followingMore: false,
        },
        new Set(),
        new Set(),
        snapshot.follows,
      ),
    ).toEqual({
      counts: {
        followers: 3,
        following: 5,
        followingAccounts: 2,
        followingProjects: 2,
        followingMore: false,
      },
      hasPending: true,
    });

    // Reusing the snapshot must not trigger any follow-up Valkey HGETALL calls.
    expect(hGetAllSpy).not.toHaveBeenCalled();
  });
});
