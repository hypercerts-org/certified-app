import type { OAuthSession } from "@atproto/oauth-client-node";
import { WriteOutcomeUnknownError, WriteRejectedError } from "@hypercerts-org/sdk";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { tooFast } from "@/server/hypercerts/write/write-messages";

vi.mock("server-only", () => ({}));

const mocks = {
  getOAuthSession: vi.fn<() => Promise<OAuthSession | null>>(),
  mayPublish: vi.fn<(...args: unknown[]) => Promise<boolean>>(),
  createCollection: vi.fn(),
  updateCollection: vi.fn(),
  addCollectionItems: vi.fn(),
  removeCollectionItems: vi.fn(),
  deleteCollection: vi.fn(),
  getIndexedList: vi.fn(),
  getIndexedListsByType: vi.fn(),
  getIndexedEndorsementsOf: vi.fn(),
  badgeAwardIndexed: vi.fn(),
  findEndorsementDefinition: vi.fn(),
  awardBadge: vi.fn(),
  deleteBadgeAward: vi.fn(),
  readRepositoryFor: vi.fn(),
  readPublicRecord: vi.fn(),
  resolveAccountProfileRef: vi.fn(),
  getDid: vi.fn(),
  waitForIndex: vi.fn(),
  updateTag: vi.fn(),
  withinRateLimit: vi.fn<(...args: unknown[]) => Promise<boolean>>(async () => true),
};

vi.mock("next/cache", () => ({ updateTag: (...args: unknown[]) => mocks.updateTag(...args) }));
vi.mock("@/server/valkey", () => ({
  withinRateLimit: (...args: unknown[]) => mocks.withinRateLimit(...args),
}));
vi.mock("@/server/auth/dal", () => ({
  getOAuthSession: () => mocks.getOAuthSession(),
  SessionUnavailableError: class SessionUnavailableError extends Error {},
}));
vi.mock("@/server/groups/cgs-members", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/groups/cgs-members")>()),
  isMember: (...args: unknown[]) => mocks.mayPublish(...args),
}));
vi.mock("@/server/hypercerts/write/index-wait", () => ({
  waitForIndex: (check: () => Promise<boolean>) => mocks.waitForIndex(check),
}));
vi.mock("@/server/hypercerts/queries", () => ({
  getIndexedList: (...args: unknown[]) => mocks.getIndexedList(...args),
  getIndexedListsByType: (...args: unknown[]) => mocks.getIndexedListsByType(...args),
  getIndexedEndorsementsOf: (...args: unknown[]) => mocks.getIndexedEndorsementsOf(...args),
  badgeAwardIndexed: (...args: unknown[]) => mocks.badgeAwardIndexed(...args),
}));
vi.mock("@hypercerts-org/sdk/badge", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@hypercerts-org/sdk/badge")>()),
  awardBadge: (...args: unknown[]) => mocks.awardBadge(...args),
  deleteBadgeAward: (...args: unknown[]) => mocks.deleteBadgeAward(...args),
}));
vi.mock("@/server/external/identity", () => ({
  getDid: (...args: unknown[]) => mocks.getDid(...args),
  safeFetch: fetch,
}));
vi.mock("@hypercerts-org/sdk/collection", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@hypercerts-org/sdk/collection")>();
  return {
    ...actual,
    createCollection: (...args: unknown[]) => mocks.createCollection(...args),
    updateCollection: (...args: unknown[]) => mocks.updateCollection(...args),
    addCollectionItems: (...args: unknown[]) => mocks.addCollectionItems(...args),
    removeCollectionItems: (...args: unknown[]) => mocks.removeCollectionItems(...args),
    deleteCollection: (...args: unknown[]) => mocks.deleteCollection(...args),
  };
});
vi.mock("@/server/hypercerts/write/repo-reads", async (importOriginal) => ({
  awardedBadgeUri: (await importOriginal<typeof import("@/server/hypercerts/write/repo-reads")>())
    .awardedBadgeUri,
  readRepositoryFor: (...args: unknown[]) => mocks.readRepositoryFor(...args),
  readPublicRecord: (...args: unknown[]) => mocks.readPublicRecord(...args),
  resolveAccountProfileRef: (...args: unknown[]) => mocks.resolveAccountProfileRef(...args),
  findEndorsementDefinition: (...args: unknown[]) => mocks.findEndorsementDefinition(...args),
}));

const {
  createList,
  editList,
  addListItems,
  removeListItems,
  removeAndDeleteEndorsements,
  deleteList,
  getListsForItem,
  setListMembership,
  createListWithItem,
} = await import("./list");

const USER = "did:plc:user11111111111111111111";
const ORG = "did:plc:org111111111111111111111";
const OTHER = "did:plc:other1111111111111111111";
const LIST_URI = `at://${USER}/org.hypercerts.collection/list1`;
const FAKE_SESSION = { did: USER, fetchHandler: vi.fn() } as unknown as OAuthSession;
/** The list being edited/mutated: an activities list. */
const FAKE_REPO = {
  did: USER,
  getRecord: vi.fn<() => Promise<{ cid: string; value: Record<string, unknown> } | null>>(
    async () => ({ cid: "bafylist", value: { type: "list:certs", items: [] } }),
  ),
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.withinRateLimit.mockResolvedValue(true);
  mocks.getOAuthSession.mockResolvedValue(FAKE_SESSION);
  mocks.mayPublish.mockResolvedValue(true);
  mocks.readRepositoryFor.mockResolvedValue(FAKE_REPO);
  mocks.waitForIndex.mockResolvedValue(true);
  mocks.createCollection.mockResolvedValue({ uri: LIST_URI, cid: "bafylist", tags: [], items: [] });
  mocks.updateCollection.mockResolvedValue({ uri: LIST_URI, cid: "bafyupdated" });
  mocks.addCollectionItems.mockImplementation(async (_context, input: { items: unknown[] }) => ({
    uri: LIST_URI,
    cid: "bafyadded",
    added: input.items.length,
    skipped: 0,
    items: [],
  }));
  mocks.removeCollectionItems.mockResolvedValue({ uri: LIST_URI, cid: "bafyremoved", removed: 1 });
  mocks.deleteCollection.mockResolvedValue(undefined);
  mocks.getDid.mockResolvedValue(OTHER);
  mocks.resolveAccountProfileRef.mockResolvedValue({
    uri: `at://${OTHER}/app.certified.actor.profile/self`,
    cid: "bafyprof",
  });
  mocks.readPublicRecord.mockImplementation(async (uri: string) => ({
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

  // The lexicon caps a collection title at 80 graphemes; a longer name used
  // to pass here and then fail in the SDK with a generic message.
  it("refuses a name over 80 characters before writing, and counts as a reader does", async () => {
    const res = await createList(USER, { kind: "Activities", title: "a".repeat(81) });
    expect(res).toMatchObject({ ok: false, message: "Name must be 80 characters or fewer." });
    expect(mocks.createCollection).not.toHaveBeenCalled();

    await createList(USER, { kind: "Activities", title: "🌱".repeat(80) });
    expect(mocks.createCollection).toHaveBeenCalled();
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
  it("updates list details via SDK updateCollection and expires list + projects + actor tags", async () => {
    const res = await editList(USER, "list1", { title: "Renamed", description: "Updated" });
    expect(res).toEqual({ ok: true, indexed: true });
    expect(mocks.updateCollection).toHaveBeenCalledWith(
      expect.anything(),
      {
        collection: { uri: LIST_URI, cid: "bafylist" },
        title: "Renamed",
        description: "Updated",
      },
      undefined,
    );
    expect(mocks.updateTag.mock.calls.flat()).toEqual([
      `list:${LIST_URI}`,
      `projects:${USER}`,
      `feed:${USER}`,
    ]);
  });

  it("deletes a list via SDK deleteCollection and returns the workspace lists URL", async () => {
    const res = await deleteList(USER, "list1");
    expect(res).toEqual({ ok: true, href: `/${USER}/workspace/lists`, indexed: true });
    expect(mocks.deleteCollection).toHaveBeenCalledWith(
      expect.anything(),
      { collection: { uri: LIST_URI } },
      undefined,
    );
  });

  it("maps InvalidSwap conflict cleanly", async () => {
    mocks.updateCollection.mockRejectedValueOnce(
      new WriteRejectedError("changed", [], { status: 400, code: "InvalidSwap" }),
    );
    expect(await editList(USER, "list1", { title: "X", description: "" })).toMatchObject({
      ok: false,
      reason: "conflict",
    });
  });
});

describe("addListItems & removeListItems", () => {
  it("adds what the list holds via SDK addCollectionItems, and reports lines not found or of another kind", async () => {
    mocks.getDid.mockImplementation(async (handle: string) =>
      handle === "alice.bsky.social" ? OTHER : null,
    );
    const res = await addListItems(USER, "list1", [
      "@alice.bsky.social",
      "not-a-valid-entry",
      `at://${OTHER}/org.hypercerts.claim.activity/a1`,
      `at://${OTHER}/org.hypercerts.collection/p1`,
    ]);

    expect(res).toMatchObject({
      ok: true,
      added: 1,
      skipped: 0,
      unresolved: ["not-a-valid-entry"],
      wrongKind: ["@alice.bsky.social", `at://${OTHER}/org.hypercerts.collection/p1`],
    });
    expect(mocks.addCollectionItems).toHaveBeenCalledWith(
      expect.anything(),
      {
        collection: { uri: LIST_URI, cid: "bafylist" },
        items: [{ uri: `at://${OTHER}/org.hypercerts.claim.activity/a1` }],
      },
      undefined,
    );
  });

  it("leaves skipping listed items to the SDK, and writes nothing when every item is listed", async () => {
    const [a1, a2] = ["a1", "a2"].map(
      (key) => `at://${OTHER}/org.hypercerts.claim.activity/${key}`,
    );
    const listed = {
      cid: "bafylist",
      value: { type: "list:certs", items: [{ itemIdentifier: { uri: a1 } }] },
    };

    FAKE_REPO.getRecord.mockResolvedValueOnce(listed);
    expect(await addListItems(USER, "list1", [a1])).toMatchObject({
      ok: true,
      added: 0,
      skipped: 1,
    });
    expect(mocks.addCollectionItems).not.toHaveBeenCalled();

    FAKE_REPO.getRecord.mockResolvedValueOnce(listed);
    mocks.addCollectionItems.mockResolvedValueOnce({
      uri: LIST_URI,
      cid: "bafyadded",
      added: 1,
      skipped: 1,
      items: [],
    });
    expect(await addListItems(USER, "list1", [a1, a2])).toMatchObject({
      ok: true,
      added: 1,
      skipped: 1,
    });
    expect(mocks.addCollectionItems).toHaveBeenCalledWith(
      expect.anything(),
      { collection: { uri: LIST_URI, cid: "bafylist" }, items: [{ uri: a1 }, { uri: a2 }] },
      undefined,
    );
  });

  it("writes nothing when no line fits the list", async () => {
    const res = await addListItems(USER, "list1", [`at://${OTHER}/org.hypercerts.collection/p1`]);
    expect(res).toMatchObject({
      ok: true,
      added: 0,
      wrongKind: [`at://${OTHER}/org.hypercerts.collection/p1`],
    });
    expect(mocks.addCollectionItems).not.toHaveBeenCalled();
  });

  describe("on an Endorsements list, pasted accounts are endorsed", () => {
    const SECOND = "did:plc:second111111111111111111";
    const awardUri = (n: number) => `at://${USER}/app.certified.badge.award/a${n}`;
    const endorsementsList = (count: number) => ({
      cid: "bafylist",
      value: {
        type: "list:endorsements",
        items: Array.from({ length: count }, (_, i) => ({
          itemIdentifier: { uri: `at://${USER}/app.certified.badge.award/old${i}` },
        })),
      },
    });

    beforeEach(() => {
      mocks.getIndexedEndorsementsOf.mockResolvedValue(new Map());
      mocks.findEndorsementDefinition.mockResolvedValue(
        `at://${USER}/app.certified.badge.definition/endorse`,
      );
      let n = 0;
      mocks.awardBadge.mockImplementation(async () => {
        n++;
        return {
          uri: awardUri(n),
          cid: `bafyaward${n}`,
          definition: { uri: `at://${USER}/app.certified.badge.definition/endorse` },
        };
      });
    });

    it("endorses, then adds the new endorsements to the list", async () => {
      FAKE_REPO.getRecord.mockResolvedValueOnce(endorsementsList(0));
      const res = await addListItems(USER, "list1", [OTHER, SECOND]);
      expect(res).toMatchObject({ ok: true, added: 2 });
      expect(mocks.awardBadge).toHaveBeenCalledTimes(2);
      expect(mocks.addCollectionItems).toHaveBeenCalledWith(
        expect.anything(),
        {
          collection: { uri: LIST_URI, cid: "bafylist" },
          items: [{ uri: awardUri(1) }, { uri: awardUri(2) }],
        },
        undefined,
      );
    });

    // Each pasted account is an endorsement written, which one call must not hide.
    it("counts each new endorsement against its own limit, before writing any", async () => {
      FAKE_REPO.getRecord.mockResolvedValueOnce(endorsementsList(0));
      mocks.withinRateLimit.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
      expect(await addListItems(USER, "list1", [OTHER, SECOND])).toEqual(tooFast());
      expect(mocks.withinRateLimit).toHaveBeenLastCalledWith(
        `write:list-endorsement:${USER}`,
        200,
        2,
      );
      expect(mocks.awardBadge).not.toHaveBeenCalled();
      expect(mocks.addCollectionItems).not.toHaveBeenCalled();
    });

    it("looks up existing endorsements for every account in one call and lists them instead of endorsing again", async () => {
      FAKE_REPO.getRecord.mockResolvedValueOnce(endorsementsList(0));
      const existing = `at://${USER}/app.certified.badge.award/existing`;
      mocks.getIndexedEndorsementsOf.mockResolvedValueOnce(
        new Map([[OTHER, { uri: existing, cid: "bafyexisting" }]]),
      );
      const res = await addListItems(USER, "list1", [OTHER, SECOND]);
      expect(res).toMatchObject({ ok: true, added: 2 });
      expect(mocks.getIndexedEndorsementsOf).toHaveBeenCalledTimes(1);
      expect(mocks.getIndexedEndorsementsOf).toHaveBeenCalledWith(USER, [OTHER, SECOND]);
      expect(mocks.awardBadge).toHaveBeenCalledTimes(1);
      expect(mocks.addCollectionItems).toHaveBeenCalledWith(
        expect.anything(),
        {
          collection: { uri: LIST_URI, cid: "bafylist" },
          items: [{ uri: existing }, { uri: awardUri(1) }],
        },
        undefined,
      );
    });

    it("refuses a list that the new endorsements would overfill before writing anything", async () => {
      FAKE_REPO.getRecord.mockResolvedValueOnce(endorsementsList(999));
      const res = await addListItems(USER, "list1", [OTHER, SECOND]);
      expect(res).toMatchObject({ ok: false, reason: "invalid" });
      expect(mocks.awardBadge).not.toHaveBeenCalled();
      expect(mocks.addCollectionItems).not.toHaveBeenCalled();
    });

    it("reports unknown, not invalid, when an award fails after another was written", async () => {
      FAKE_REPO.getRecord.mockResolvedValueOnce(endorsementsList(0));
      mocks.awardBadge
        .mockResolvedValueOnce({
          uri: awardUri(1),
          cid: "bafyaward1",
          definition: { uri: `at://${USER}/app.certified.badge.definition/endorse` },
        })
        .mockRejectedValueOnce(
          new WriteRejectedError("awardBadge", [], { status: 400, code: "InvalidRequest" }),
        );
      const res = await addListItems(USER, "list1", [OTHER, SECOND]);
      expect(res).toMatchObject({ ok: false, reason: "unknown" });
      expect(mocks.addCollectionItems).not.toHaveBeenCalled();
      // The endorsement that was written still shows: its pages are expired.
      expect(mocks.updateTag).toHaveBeenCalledWith(expect.stringContaining(OTHER));
    });

    it("reports unknown, not invalid, when adding to the list fails after endorsing", async () => {
      FAKE_REPO.getRecord.mockResolvedValueOnce(endorsementsList(0));
      mocks.addCollectionItems.mockRejectedValueOnce(
        new WriteRejectedError("addCollectionItems", [], { status: 400, code: "InvalidRequest" }),
      );
      const res = await addListItems(USER, "list1", [OTHER]);
      expect(res).toMatchObject({ ok: false, reason: "unknown" });
    });

    it("refuses when the first award is rejected, since nothing was written", async () => {
      FAKE_REPO.getRecord.mockResolvedValueOnce(endorsementsList(0));
      mocks.awardBadge.mockRejectedValueOnce(
        new WriteRejectedError("awardBadge", [], { status: 400, code: "InvalidRequest" }),
      );
      const res = await addListItems(USER, "list1", [OTHER]);
      expect(res).toMatchObject({ ok: false, reason: "invalid" });
      expect(mocks.addCollectionItems).not.toHaveBeenCalled();
    });
  });

  it("removes selected AT-URIs via SDK removeCollectionItems and rejects non-URI inputs", async () => {
    expect(await removeListItems(USER, "list1", ["not-a-uri"])).toMatchObject({
      ok: false,
      reason: "invalid",
    });
    const uri = `at://${OTHER}/org.hypercerts.claim.activity/a1`;
    const res = await removeListItems(USER, "list1", [uri]);
    expect(res).toEqual({ ok: true, removed: 1, indexed: true });
    expect(mocks.removeCollectionItems).toHaveBeenCalledWith(
      expect.anything(),
      { collection: { uri: LIST_URI, cid: "bafylist" }, items: [{ uri }] },
      undefined,
    );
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
    expect(mocks.addCollectionItems).not.toHaveBeenCalled();

    expect(
      await setListMembership(USER, "list1", {
        kind: "Activities",
        target: projectUri,
        include: true,
      }),
    ).toMatchObject({ ok: false, reason: "invalid" });
    expect(mocks.addCollectionItems).not.toHaveBeenCalled();

    expect(
      await setListMembership(USER, "list1", {
        kind: "Activities",
        target: activityUri,
        include: true,
      }),
    ).toEqual({ ok: true, included: true, indexed: true });
    expect(mocks.addCollectionItems).toHaveBeenCalledWith(
      expect.anything(),
      { collection: { uri: LIST_URI, cid: "bafylist" }, items: [{ uri: activityUri }] },
      undefined,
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
    expect(mocks.removeCollectionItems).toHaveBeenCalledWith(
      expect.anything(),
      { collection: { uri: LIST_URI, cid: "bafylist" }, items: [{ uri: activityUri }] },
      undefined,
    );
  });

  it("createListWithItem rejects wrong-kind targets before creating and creates atomically with initial item", async () => {
    const projectUri = `at://${OTHER}/org.hypercerts.collection/p1`;
    const activityUri = `at://${OTHER}/org.hypercerts.claim.activity/a1`;

    expect(
      await createListWithItem(USER, {
        kind: "Activities",
        title: "Round 4",
        target: projectUri,
      }),
    ).toMatchObject({ ok: false, reason: "invalid" });
    expect(mocks.createCollection).not.toHaveBeenCalled();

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
    expect(mocks.createCollection).toHaveBeenCalledWith(
      expect.anything(),
      { title: "Round 4", type: "list:certs", items: [{ uri: activityUri }] },
      undefined,
    );

    mocks.createCollection.mockRejectedValueOnce(new WriteOutcomeUnknownError("timeout", []));
    expect(
      await createListWithItem(USER, {
        kind: "Activities",
        title: "Round 5",
        target: activityUri,
      }),
    ).toMatchObject({ ok: false, reason: "unknown" });
  });

  it("removeAndDeleteEndorsements enforces batch cap, rate limit, list type, listed-item ownership, and unknown partial failure (#341)", async () => {
    const listedAward = `at://${USER}/app.certified.badge.award/a1`;
    const listedAward2 = `at://${USER}/app.certified.badge.award/a2`;
    const unlistedAward = `at://${USER}/app.certified.badge.award/unlisted`;

    // >200 items rejected upfront.
    const tooMany = Array.from({ length: 201 }, (_, i) => ({
      uri: `at://${USER}/app.certified.badge.award/x${i}`,
    }));
    expect(await removeAndDeleteEndorsements(USER, "list1", tooMany)).toMatchObject({
      ok: false,
      reason: "invalid",
    });

    // Rate limited (>5 calls/min) -> unavailable; batches >50 and <=200 pass the batch cap.
    const batch51 = Array.from({ length: 51 }, (_, i) => ({
      uri: `at://${USER}/app.certified.badge.award/x${i}`,
    }));
    mocks.withinRateLimit.mockImplementationOnce(async () => true).mockResolvedValueOnce(false);
    expect(await removeAndDeleteEndorsements(USER, "list1", batch51)).toEqual(tooFast());
    expect(mocks.withinRateLimit).toHaveBeenCalledWith(`write:list:${USER}`, 60);
    expect(mocks.withinRateLimit).toHaveBeenCalledWith(`write:list-bulk-delete:${USER}`, 5);

    // Non-endorsement list rejected.
    mocks.readRepositoryFor.mockResolvedValueOnce({
      did: USER,
      getRecord: vi.fn(async () => ({
        cid: "bafylist",
        value: { type: "list:projects", items: [{ itemIdentifier: { uri: listedAward } }] },
      })),
    });
    expect(await removeAndDeleteEndorsements(USER, "list1", [{ uri: listedAward }])).toMatchObject({
      ok: false,
      reason: "invalid",
    });
    expect(mocks.deleteBadgeAward).not.toHaveBeenCalled();

    // Only awards actually listed are deleted; unlisted awards are ignored.
    mocks.removeCollectionItems.mockResolvedValueOnce({ removed: 1, cid: "bafylist2" });
    mocks.deleteBadgeAward.mockResolvedValueOnce(undefined);
    mocks.readRepositoryFor.mockResolvedValueOnce({
      did: USER,
      getRecord: vi.fn(async (collection: string) =>
        collection === "org.hypercerts.collection"
          ? {
              cid: "bafylist",
              value: {
                type: "list:endorsements",
                items: [{ itemIdentifier: { uri: listedAward } }],
              },
            }
          : null,
      ),
    });
    const ok = await removeAndDeleteEndorsements(USER, "list1", [
      { uri: listedAward, subjectDid: OTHER },
      { uri: unlistedAward },
    ]);
    expect(ok).toEqual({ ok: true, removed: 1, deleted: 1, indexed: true });
    expect(mocks.deleteBadgeAward).toHaveBeenCalledTimes(1);
    expect(mocks.deleteBadgeAward).toHaveBeenCalledWith(
      expect.anything(),
      { award: { uri: listedAward } },
      undefined,
    );

    // Partial failure after collection removal / first delete returns "unknown".
    mocks.removeCollectionItems.mockResolvedValueOnce({ removed: 2, cid: "bafylist3" });
    mocks.deleteBadgeAward
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error("pds timeout"));
    mocks.readRepositoryFor.mockResolvedValueOnce({
      did: USER,
      getRecord: vi.fn(async (collection: string) =>
        collection === "org.hypercerts.collection"
          ? {
              cid: "bafylist2",
              value: {
                type: "list:endorsements",
                items: [
                  { itemIdentifier: { uri: listedAward } },
                  { itemIdentifier: { uri: listedAward2 } },
                ],
              },
            }
          : null,
      ),
    });
    const partial = await removeAndDeleteEndorsements(USER, "list1", [
      { uri: listedAward },
      { uri: listedAward2 },
    ]);
    expect(partial).toMatchObject({ ok: false, reason: "unknown" });
  });

  it("enforces the shared 60/min per-user rate limit in withListAccess before calling the SDK", async () => {
    mocks.withinRateLimit.mockResolvedValueOnce(false);
    expect(await createList(USER, { kind: "Activities", title: "Too fast" })).toMatchObject({
      ok: false,
      reason: "unavailable",
    });
    expect(mocks.withinRateLimit).toHaveBeenLastCalledWith(`write:list:${USER}`, 60);
    expect(mocks.createCollection).not.toHaveBeenCalled();

    mocks.withinRateLimit.mockResolvedValueOnce(false);
    expect(await deleteList(USER, "list1")).toMatchObject({
      ok: false,
      reason: "unavailable",
    });
    expect(mocks.withinRateLimit).toHaveBeenLastCalledWith(`write:list:${USER}`, 60);
    expect(mocks.deleteCollection).not.toHaveBeenCalled();
  });
});
