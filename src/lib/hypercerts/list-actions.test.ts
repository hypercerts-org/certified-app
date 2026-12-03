import type { OAuthSession } from "@atproto/oauth-client-node";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { WriteError } from "./writes";

vi.mock("server-only", () => ({}));

const mocks = {
  getOAuthSession: vi.fn<() => Promise<OAuthSession | null>>(),
  mayPublish: vi.fn<(...args: unknown[]) => Promise<boolean>>(),
  createCollection: vi.fn(),
  awardBadge: vi.fn(),
  badgeAwardIndexed: vi.fn(),
  getIndexedEndorsement: vi.fn(),
  getIndexedList: vi.fn(),
  getIndexedListsByType: vi.fn(),
  repositoryFor: vi.fn(),
  findEndorsementDefinition: vi.fn(),
  updateListDetails: vi.fn(),
  addItemsToList: vi.fn(),
  removeItemsFromList: vi.fn(),
  deleteCollectionRecord: vi.fn(),
  resolvePublicRecord: vi.fn(),
  resolveAccountProfileRef: vi.fn(),
  getDid: vi.fn(),
  waitForIndex: vi.fn(),
  updateTag: vi.fn(),
};

vi.mock("next/cache", () => ({ updateTag: (...args: unknown[]) => mocks.updateTag(...args) }));
vi.mock("@/lib/auth/dal", () => ({
  getOAuthSession: () => mocks.getOAuthSession(),
  SessionUnavailableError: class SessionUnavailableError extends Error {},
}));
vi.mock("@/lib/cgs", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/cgs")>()),
  isMember: (...args: unknown[]) => mocks.mayPublish(...args),
}));
vi.mock("@/lib/hypercerts/index-wait", () => ({
  waitForIndex: (check: () => Promise<boolean>) => mocks.waitForIndex(check),
}));
vi.mock("@/lib/hypercerts/queries", () => ({
  badgeAwardIndexed: (...args: unknown[]) => mocks.badgeAwardIndexed(...args),
  getIndexedEndorsement: (...args: unknown[]) => mocks.getIndexedEndorsement(...args),
  getIndexedList: (...args: unknown[]) => mocks.getIndexedList(...args),
  getIndexedListsByType: (...args: unknown[]) => mocks.getIndexedListsByType(...args),
}));
vi.mock("@/lib/identity", () => ({
  getDid: (...args: unknown[]) => mocks.getDid(...args),
}));
vi.mock("@hypercerts-org/sdk/badge", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@hypercerts-org/sdk/badge")>();
  return { ...actual, awardBadge: (...args: unknown[]) => mocks.awardBadge(...args) };
});
vi.mock("@hypercerts-org/sdk/collection", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@hypercerts-org/sdk/collection")>();
  return { ...actual, createCollection: (...args: unknown[]) => mocks.createCollection(...args) };
});
vi.mock("@/lib/hypercerts/writes", async (importOriginal) => {
  const writesActual = await importOriginal<typeof import("./writes")>();
  return {
    ...writesActual,
    repositoryFor: (...args: unknown[]) => mocks.repositoryFor(...args),
    findEndorsementDefinition: (...args: unknown[]) => mocks.findEndorsementDefinition(...args),
    updateListDetails: (...args: unknown[]) => mocks.updateListDetails(...args),
    addItemsToList: (...args: unknown[]) => mocks.addItemsToList(...args),
    removeItemsFromList: (...args: unknown[]) => mocks.removeItemsFromList(...args),
    deleteCollectionRecord: (...args: unknown[]) => mocks.deleteCollectionRecord(...args),
    resolvePublicRecord: (...args: unknown[]) => mocks.resolvePublicRecord(...args),
    resolveAccountProfileRef: (...args: unknown[]) => mocks.resolveAccountProfileRef(...args),
  };
});

const {
  createList,
  editList,
  addListItems,
  removeListItems,
  deleteList,
  getListsForItem,
  setListMembership,
  createListWithItem,
} = await import("./list-actions");

const USER = "did:plc:user11111111111111111111";
const ORG = "did:plc:org111111111111111111111";
const OTHER = "did:plc:other1111111111111111111";
const LIST_URI = `at://${USER}/org.hypercerts.collection/list1`;
const FAKE_SESSION = { did: USER, fetchHandler: vi.fn() } as unknown as OAuthSession;
/** The list being added to: an activities list. */
const FAKE_REPO = {
  did: USER,
  getRecord: vi.fn<() => Promise<{ cid: string; value: Record<string, unknown> } | null>>(
    async () => ({ cid: "bafylist", value: { type: "list:certs", items: [] } }),
  ),
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getOAuthSession.mockResolvedValue(FAKE_SESSION);
  mocks.mayPublish.mockResolvedValue(true);
  mocks.repositoryFor.mockResolvedValue(FAKE_REPO);
  mocks.waitForIndex.mockResolvedValue(true);
  mocks.getIndexedEndorsement.mockResolvedValue(null);
  mocks.badgeAwardIndexed.mockResolvedValue(true);
  mocks.findEndorsementDefinition.mockResolvedValue(null);
  mocks.awardBadge.mockResolvedValue({
    uri: `at://${USER}/app.certified.badge.award/award1`,
    cid: "bafyaward1",
    definition: {
      uri: `at://${USER}/app.certified.badge.definition/def1`,
      cid: "bafydef1",
      created: true,
    },
  });
  mocks.createCollection.mockResolvedValue({ uri: LIST_URI, cid: "bafylist", tags: [], items: [] });
  mocks.updateListDetails.mockResolvedValue({ uri: LIST_URI, cid: "bafyupdated" });
  mocks.addItemsToList.mockResolvedValue({
    stored: { uri: LIST_URI, cid: "bafyadded" },
    added: 1,
    skipped: 0,
  });
  mocks.removeItemsFromList.mockResolvedValue({
    stored: { uri: LIST_URI, cid: "bafyremoved" },
    removed: 1,
  });
  mocks.deleteCollectionRecord.mockResolvedValue(undefined);
  mocks.getDid.mockResolvedValue(OTHER);
  mocks.resolveAccountProfileRef.mockResolvedValue({
    uri: `at://${OTHER}/app.certified.actor.profile/self`,
    cid: "bafyprof",
  });
  mocks.resolvePublicRecord.mockImplementation(async (uri: string) => ({
    uri,
    cid: uri.includes("claim.activity") ? "bafyact" : "bafyproj",
    value: uri.includes("claim.activity") ? {} : { type: "project" },
  }));
});

describe("createList", () => {
  it("maps list kinds to Certified collection types and writes via SDK createCollection", async () => {
    const res = await createList(ORG, {
      kind: "Activities",
      title: "Round 3",
      description: "Finalists",
    });

    expect(res).toEqual({
      ok: true,
      href: `/${ORG}/workspace/lists/list1`,
      indexed: true,
    });
    expect(mocks.createCollection).toHaveBeenCalledWith(
      expect.anything(),
      { title: "Round 3", type: "list:certs", description: "Finalists" },
      { repo: ORG },
    );
    expect(mocks.updateTag.mock.calls.flat()).toEqual([`projects:${ORG}`, `feed:${ORG}`]);
  });

  it("maps Endorsements lists to list:endorsements", async () => {
    await createList(USER, { kind: "Endorsements", title: "References" });
    expect(mocks.createCollection).toHaveBeenCalledWith(
      expect.anything(),
      { title: "References", type: "list:endorsements", description: undefined },
      undefined,
    );
  });
});

describe("editList & deleteList", () => {
  it("updates list details and expires list + projects + actor tags", async () => {
    const res = await editList(USER, "list1", { title: "Renamed", description: "Updated" });
    expect(res).toEqual({ ok: true, indexed: true });
    expect(mocks.updateListDetails).toHaveBeenCalledWith(FAKE_REPO, "list1", {
      title: "Renamed",
      description: "Updated",
    });
    expect(mocks.updateTag.mock.calls.flat()).toEqual([
      `list:${LIST_URI}`,
      `projects:${USER}`,
      `feed:${USER}`,
    ]);
  });

  it("deletes a list and returns the workspace lists URL", async () => {
    const res = await deleteList(USER, "list1");
    expect(res).toEqual({ ok: true, href: `/${USER}/workspace/lists`, indexed: true });
    expect(mocks.deleteCollectionRecord).toHaveBeenCalledWith(FAKE_REPO, "list1");
  });

  it("maps WriteError conflict cleanly", async () => {
    mocks.updateListDetails.mockRejectedValueOnce(new WriteError("conflict", "changed"));
    expect(await editList(USER, "list1", { title: "X", description: "" })).toMatchObject({
      ok: false,
      reason: "conflict",
    });
  });
});

describe("addListItems & removeListItems", () => {
  it("adds what the list holds, and reports lines not found or of another kind", async () => {
    mocks.getDid.mockImplementation(async (handle: string) =>
      handle === "alice.bsky.social" ? OTHER : null,
    );
    const res = await addListItems(USER, "list1", [
      "@alice.bsky.social",
      "not-a-valid-entry",
      `at://${OTHER}/org.hypercerts.claim.activity/a1`,
      `at://${OTHER}/org.hypercerts.collection/p1`,
    ]);

    // An activities list: the activity goes in; the account and the project don't.
    expect(res).toMatchObject({
      ok: true,
      added: 1,
      skipped: 0,
      unresolved: ["not-a-valid-entry"],
      wrongKind: ["@alice.bsky.social", `at://${OTHER}/org.hypercerts.collection/p1`],
    });
    expect(mocks.addItemsToList).toHaveBeenCalledWith(
      FAKE_REPO,
      "list1",
      [{ uri: `at://${OTHER}/org.hypercerts.claim.activity/a1`, cid: "bafyact" }],
      expect.objectContaining({ cid: "bafylist" }),
    );
  });

  it("writes nothing when no line fits the list", async () => {
    const res = await addListItems(USER, "list1", [`at://${OTHER}/org.hypercerts.collection/p1`]);
    expect(res).toMatchObject({
      ok: true,
      added: 0,
      wrongKind: [`at://${OTHER}/org.hypercerts.collection/p1`],
    });
    expect(mocks.addItemsToList).not.toHaveBeenCalled();
  });

  it("resolves handles in an endorsement list by reusing existing endorsements and auto-endorsing new ones", async () => {
    const BOB = "did:plc:bob222222222222222222222";
    const endorsementRepo = {
      did: USER,
      getRecord: vi.fn(async () => ({
        cid: "bafyelist",
        value: { type: "list:endorsements", items: [] },
      })),
    };
    mocks.repositoryFor.mockResolvedValueOnce(endorsementRepo);
    mocks.getDid.mockImplementation(async (handle: string) =>
      handle === "alice.bsky.social"
        ? OTHER
        : handle === "bob.bsky.social"
          ? BOB
          : handle === "me.bsky.social"
            ? USER
            : null,
    );
    mocks.getIndexedEndorsement.mockImplementation(async (_actor: string, subject: string) =>
      subject === OTHER
        ? { uri: `at://${USER}/app.certified.badge.award/existing`, cid: "bafyexisting" }
        : null,
    );
    mocks.addItemsToList.mockResolvedValueOnce({
      stored: { uri: LIST_URI, cid: "bafyadded2" },
      added: 2,
      skipped: 0,
    });

    const res = await addListItems(USER, "list1", [
      "@alice.bsky.social",
      "@bob.bsky.social",
      "@me.bsky.social",
    ]);

    expect(res).toMatchObject({
      ok: true,
      added: 2,
      skipped: 0,
      unresolved: [],
      wrongKind: ["@me.bsky.social"],
    });
    expect(mocks.awardBadge).toHaveBeenCalledTimes(1);
    expect(mocks.awardBadge).toHaveBeenCalledWith(
      expect.anything(),
      {
        definition: { title: "Endorsement", badgeType: "endorsement" },
        subject: { did: BOB },
      },
      undefined,
    );
    expect(mocks.addItemsToList).toHaveBeenCalledWith(
      endorsementRepo,
      "list1",
      [
        { uri: `at://${USER}/app.certified.badge.award/existing`, cid: "bafyexisting" },
        { uri: `at://${USER}/app.certified.badge.award/award1`, cid: "bafyaward1" },
      ],
      undefined,
    );
  });

  it("reports unknown and still expires tags if a later write fails after creating an endorsement", async () => {
    const BOB = "did:plc:bob222222222222222222222";
    const endorsementRepo = {
      did: USER,
      getRecord: vi.fn(async () => ({
        cid: "bafyelist",
        value: { type: "list:endorsements", items: [] },
      })),
    };
    mocks.repositoryFor.mockResolvedValueOnce(endorsementRepo);
    mocks.getDid.mockResolvedValueOnce(BOB);
    mocks.getIndexedEndorsement.mockResolvedValueOnce(null);
    mocks.addItemsToList.mockRejectedValueOnce(new Error("boom"));

    const res = await addListItems(USER, "list1", ["@bob.bsky.social"]);

    expect(res).toMatchObject({ ok: false, reason: "unknown" });
    expect(mocks.updateTag).toHaveBeenCalledWith(`endorsements:${USER}`);
    expect(mocks.updateTag).toHaveBeenCalledWith(`endorsements:${BOB}`);
  });

  it("removes selected AT-URIs and rejects non-URI inputs", async () => {
    expect(await removeListItems(USER, "list1", ["not-a-uri"])).toMatchObject({
      ok: false,
      reason: "invalid",
    });
    const uri = `at://${OTHER}/org.hypercerts.claim.activity/a1`;
    const res = await removeListItems(USER, "list1", [uri]);
    expect(res).toEqual({ ok: true, removed: 1, indexed: true });
    expect(mocks.removeItemsFromList).toHaveBeenCalledWith(FAKE_REPO, "list1", new Set([uri]));
  });
});

describe("visitor list actions (getListsForItem, setListMembership, createListWithItem)", () => {
  it("getListsForItem matches account DIDs in Accounts lists and AT-URIs in record lists", async () => {
    expect(await getListsForItem(USER, "Accounts", "not-a-did")).toMatchObject({
      ok: false,
      reason: "invalid",
    });

    mocks.getIndexedListsByType.mockResolvedValueOnce([
      {
        uri: LIST_URI,
        rkey: "list1",
        title: "Partners",
        itemCount: 1,
        itemUris: [`at://${OTHER}/app.certified.actor.profile/self`],
      },
      {
        uri: `at://${USER}/org.hypercerts.collection/list2`,
        rkey: "list2",
        title: "Empty",
        itemCount: 0,
        itemUris: [],
      },
    ]);

    const res = await getListsForItem(USER, "Accounts", OTHER);
    expect(res).toEqual({
      ok: true,
      lists: [
        { uri: LIST_URI, rkey: "list1", title: "Partners", itemCount: 1, included: true },
        {
          uri: `at://${USER}/org.hypercerts.collection/list2`,
          rkey: "list2",
          title: "Empty",
          itemCount: 0,
          included: false,
        },
      ],
    });
  });

  it("setListMembership rejects non-list/Project collections and mismatched item kinds", async () => {
    const activityUri = `at://${OTHER}/org.hypercerts.claim.activity/a1`;
    const projectUri = `at://${OTHER}/org.hypercerts.collection/p1`;

    // Target rkey is actually a Project (type: "project"), not a list:certs record.
    FAKE_REPO.getRecord.mockResolvedValueOnce({
      cid: "bafyproj",
      value: { type: "project", items: [] },
    });
    expect(
      await setListMembership(USER, "proj1", {
        kind: "Activities",
        target: activityUri,
        include: true,
      }),
    ).toMatchObject({ ok: false, reason: "invalid" });
    expect(mocks.addItemsToList).not.toHaveBeenCalled();

    // Target rkey is an Activities list, but the item is a Project (fails fitsList).
    expect(
      await setListMembership(USER, "list1", {
        kind: "Activities",
        target: projectUri,
        include: true,
      }),
    ).toMatchObject({ ok: false, reason: "invalid" });
    expect(mocks.addItemsToList).not.toHaveBeenCalled();

    // Happy path: add activity, then remove it.
    expect(
      await setListMembership(USER, "list1", {
        kind: "Activities",
        target: activityUri,
        include: true,
      }),
    ).toEqual({ ok: true, included: true, indexed: true });
    expect(mocks.addItemsToList).toHaveBeenCalledWith(
      FAKE_REPO,
      "list1",
      [{ uri: activityUri, cid: "bafyact" }],
      expect.objectContaining({ cid: "bafylist" }),
    );

    FAKE_REPO.getRecord.mockResolvedValueOnce({
      cid: "bafylist",
      value: { type: "list:certs", items: [{ itemIdentifier: { uri: activityUri } }] },
    });
    expect(
      await setListMembership(USER, "list1", {
        kind: "Activities",
        target: activityUri,
        include: false,
      }),
    ).toEqual({ ok: true, included: false, indexed: true });
    expect(mocks.removeItemsFromList).toHaveBeenCalledWith(
      FAKE_REPO,
      "list1",
      new Set([activityUri]),
      expect.objectContaining({ cid: "bafylist" }),
    );
  });

  it("createListWithItem rejects wrong-kind targets before creating and handles partial failure cleanly", async () => {
    const projectUri = `at://${OTHER}/org.hypercerts.collection/p1`;
    const activityUri = `at://${OTHER}/org.hypercerts.claim.activity/a1`;

    // Rejects project passed into an Activities list before creating any collection.
    expect(
      await createListWithItem(USER, {
        kind: "Activities",
        title: "Round 4",
        target: projectUri,
      }),
    ).toMatchObject({ ok: false, reason: "invalid" });
    expect(mocks.createCollection).not.toHaveBeenCalled();

    // Happy path.
    expect(
      await createListWithItem(USER, {
        kind: "Activities",
        title: "Round 4",
        target: activityUri,
      }),
    ).toEqual({
      ok: true,
      list: { uri: LIST_URI, rkey: "list1", title: "Round 4", itemCount: 1, included: true },
      indexed: true,
    });

    // Partial failure: createCollection succeeds, addItemsToList has unknown outcome.
    mocks.updateTag.mockClear();
    mocks.addItemsToList.mockRejectedValueOnce(new WriteError("unknown", "timeout"));
    const partial = await createListWithItem(USER, {
      kind: "Activities",
      title: "Round 5",
      target: activityUri,
    });
    expect(partial.ok).toBe(false);
    if (!partial.ok) {
      expect(partial.reason).toBe("unknown");
      expect(partial.message).toMatch(
        /Created "Round 5", but couldn't confirm whether this item was added/i,
      );
      expect(partial.createdList).toEqual({
        uri: LIST_URI,
        rkey: "list1",
        title: "Round 5",
        itemCount: 0,
        included: false,
      });
    }
    expect(mocks.updateTag.mock.calls.flat()).toEqual([
      `list:${LIST_URI}`,
      `projects:${USER}`,
      `feed:${USER}`,
    ]);
  });
});
