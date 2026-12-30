import type { OAuthSession } from "@atproto/oauth-client-node";
import { WriteOutcomeUnknownError, WriteRejectedError } from "@hypercerts-org/sdk";
import { buildMalformed } from "@test/malformed";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AtUri } from "@/lib/records/identifiers";
import { buildTooFastFailure } from "@/server/hypercerts/write/write-messages";

const mocks = vi.hoisted(() => ({
  getOAuthSession: vi.fn<() => Promise<OAuthSession | null>>(),
  isMember: vi.fn<(...args: unknown[]) => Promise<boolean>>(),
  getSdkContext: vi.fn(),
  createCollection: vi.fn(),
  updateCollection: vi.fn(),
  addCollectionItems: vi.fn(),
  removeCollectionItems: vi.fn(),
  deleteCollection: vi.fn(),
  getIndexedList: vi.fn(),
  getIndexedListsByType: vi.fn(),
  getIndexedEndorsementsOf: vi.fn(),
  isBadgeAwardIndexed: vi.fn(),
  findEndorsementDefinition: vi.fn(),
  awardBadge: vi.fn(),
  deleteBadgeAward: vi.fn(),
  getReadRepository: vi.fn(),
  readPublicRecord: vi.fn(),
  resolveAccountProfileRef: vi.fn(),
  getDid: vi.fn(),
  waitForIndex: vi.fn(),
  updateTag: vi.fn(),
  countInWindow: vi.fn<(...args: unknown[]) => Promise<number>>(),
}));

vi.mock("next/cache", () => ({ updateTag: (...args: unknown[]) => mocks.updateTag(...args) }));
vi.mock("@/server/valkey", () => ({
  countInWindow: (...args: unknown[]) => mocks.countInWindow(...args),
  StoreUnavailableError: class StoreUnavailableError extends Error {},
}));
vi.mock("@/server/auth/dal", () => ({
  getOAuthSession: () => mocks.getOAuthSession(),
  SessionUnavailableError: class SessionUnavailableError extends Error {},
}));
vi.mock("@/server/groups/cgs-members", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/groups/cgs-members")>()),
  isMember: (...args: unknown[]) => mocks.isMember(...args),
}));
vi.mock("@/server/hypercerts/write/sdk", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/hypercerts/write/sdk")>()),
  getSdkContext: (...args: unknown[]) => mocks.getSdkContext(...args),
}));
vi.mock("@/server/hypercerts/write/index-wait", () => ({
  waitForIndex: (check: () => Promise<boolean>) => mocks.waitForIndex(check),
}));
vi.mock("@/server/hypercerts/queries", () => ({
  getIndexedList: (...args: unknown[]) => mocks.getIndexedList(...args),
  getIndexedListsByType: (...args: unknown[]) => mocks.getIndexedListsByType(...args),
  getIndexedEndorsementsOf: (...args: unknown[]) => mocks.getIndexedEndorsementsOf(...args),
  isBadgeAwardIndexed: (...args: unknown[]) => mocks.isBadgeAwardIndexed(...args),
}));
vi.mock("@hypercerts-org/sdk/badge", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@hypercerts-org/sdk/badge")>()),
  awardBadge: (...args: unknown[]) => mocks.awardBadge(...args),
  deleteBadgeAward: (...args: unknown[]) => mocks.deleteBadgeAward(...args),
}));
vi.mock("@/server/external/identity", () => ({
  getDid: (...args: unknown[]) => mocks.getDid(...args),
  fetchPublicUrl: fetch,
}));
vi.mock("@/server/telemetry/log", () => ({ logError: vi.fn() }));
vi.mock("@hypercerts-org/sdk/collection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@hypercerts-org/sdk/collection")>()),
  createCollection: (...args: unknown[]) => mocks.createCollection(...args),
  updateCollection: (...args: unknown[]) => mocks.updateCollection(...args),
  addCollectionItems: (...args: unknown[]) => mocks.addCollectionItems(...args),
  removeCollectionItems: (...args: unknown[]) => mocks.removeCollectionItems(...args),
  deleteCollection: (...args: unknown[]) => mocks.deleteCollection(...args),
}));
vi.mock("@/server/hypercerts/write/repo-reads", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/hypercerts/write/repo-reads")>()),
  getReadRepository: (...args: unknown[]) => mocks.getReadRepository(...args),
  readPublicRecord: (...args: unknown[]) => mocks.readPublicRecord(...args),
  resolveAccountProfileRef: (...args: unknown[]) => mocks.resolveAccountProfileRef(...args),
  findEndorsementDefinition: (...args: unknown[]) => mocks.findEndorsementDefinition(...args),
}));

import {
  addListItems,
  createList,
  createListWithItem,
  deleteList,
  editList,
  getListsForItem,
  removeAndDeleteEndorsements,
  removeListItems,
  setListMembership,
} from "./list";

const USER = "did:plc:user11111111111111111111" as const;
const ORG = "did:plc:org111111111111111111111" as const;
const OTHER = "did:plc:other1111111111111111111" as const;
const SECOND = "did:plc:second111111111111111111" as const;
const LIST_URI = `at://${USER}/org.hypercerts.collection/list1` as const;
const ACTIVITY_URI = `at://${OTHER}/org.hypercerts.claim.activity/a1` as const;
const PROJECT_URI = `at://${OTHER}/org.hypercerts.collection/p1` as const;
const ENDORSE_DEF = `at://${USER}/app.certified.badge.definition/endorse` as const;
const FAKE_SESSION = { did: USER, fetchHandler: vi.fn() } as unknown as OAuthSession;

const awardUri = (n: number): AtUri => `at://${USER}/app.certified.badge.award/a${n}`;

function repoReturning(value: Record<string, unknown>, cid = "bafylist") {
  return {
    did: USER,
    getRecord: vi.fn(async (collection: string) =>
      collection === "org.hypercerts.collection" ? { cid, value } : null,
    ),
  };
}

function endorsementsListValue(count: number) {
  return {
    type: "list:endorsements",
    items: Array.from({ length: count }, (_, i) => ({
      itemIdentifier: { uri: `at://${USER}/app.certified.badge.award/old${i}` },
    })),
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getOAuthSession.mockResolvedValue(FAKE_SESSION);
  mocks.isMember.mockResolvedValue(true);
  mocks.getSdkContext.mockResolvedValue({});
  mocks.countInWindow.mockResolvedValue(1);
  mocks.getReadRepository.mockResolvedValue(repoReturning({ type: "list:certs", items: [] }));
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
  mocks.deleteBadgeAward.mockResolvedValue(undefined);
  mocks.getDid.mockResolvedValue(OTHER);
  mocks.resolveAccountProfileRef.mockResolvedValue({
    uri: `at://${OTHER}/app.certified.actor.profile/self`,
    cid: "bafyprof",
  });
  mocks.readPublicRecord.mockImplementation(async (uri: AtUri) => ({
    uri,
    cid: uri.includes("claim.activity") ? "bafyact" : "bafyproj",
    value: uri.includes("claim.activity") ? {} : { type: "project" },
  }));
});

describe("list input", () => {
  const item = { kind: "Activities" as const, target: ACTIVITY_URI };
  const tooManyAwards = Array.from({ length: 201 }, (_, i) => ({ uri: awardUri(i) }));

  it.each<[string, () => Promise<unknown>]>([
    [
      "createList, kind",
      () => createList(USER, { kind: "Recipes" as "Badges", title: "X", description: "" }),
    ],
    [
      "createList, account",
      () =>
        createList(buildMalformed("alice.example"), {
          kind: "Badges",
          title: "X",
          description: buildMalformed(""),
        }),
    ],
    ["editList, record key", () => editList(USER, "a/b", { title: "X", description: "" })],
    ["addListItems, no lines", () => addListItems(USER, "list1", [])],
    ["addListItems, over 100 lines", () => addListItems(USER, "list1", Array(101).fill("a"))],
    [
      "removeListItems, not a URI",
      () => removeListItems(USER, "list1", [buildMalformed("not-a-uri")]),
    ],
    [
      "removeAndDeleteEndorsements, over 200 items",
      () => removeAndDeleteEndorsements(USER, "list1", tooManyAwards),
    ],
    ["deleteList, record key", () => deleteList(USER, "..")],
    [
      "getListsForItem, not a DID",
      () => getListsForItem(USER, { kind: "Accounts", target: "not-a-did" }),
    ],
    [
      "setListMembership, include",
      () => setListMembership(USER, "list1", item, "yes" as unknown as boolean),
    ],
    [
      "createListWithItem, not a URI",
      () => createListWithItem(USER, { kind: "Activities", target: OTHER }, "X"),
    ],
  ])("%s: refuses malformed input before reading the session", async (_name, act) => {
    expect(await act()).toMatchObject({ ok: false, reason: "invalid" });
    expect(mocks.getOAuthSession).not.toHaveBeenCalled();
  });
});

describe("createList, editList, and deleteList", () => {
  it("maps list kinds to Certified collection types and routes org writes via CGS", async () => {
    const res = await createList(ORG, {
      kind: "Activities",
      title: "Round 3",
      description: "Finalists",
    });

    expect(res).toEqual({ ok: true, href: `/${ORG}/workspace/lists/list1`, indexed: true });
    expect(mocks.createCollection).toHaveBeenCalledWith(
      expect.anything(),
      { title: "Round 3", type: "list:certs", description: "Finalists" },
      { repo: ORG },
    );
    expect(mocks.updateTag.mock.calls.flat()).toEqual([
      `list:${LIST_URI}`,
      `projects:${ORG}`,
      `feed:${ORG}`,
    ]);

    await createList(USER, { kind: "Endorsements", title: " References ", description: "" });
    expect(mocks.createCollection).toHaveBeenLastCalledWith(
      expect.anything(),
      { title: "References", type: "list:endorsements", description: undefined },
      undefined,
    );
  });

  it("saves a list's title and description over the version it read, and expires its pages", async () => {
    const res = await editList(USER, "list1", { title: " Renamed ", description: "Updated" });

    expect(res).toEqual({ ok: true, indexed: true });
    expect(mocks.updateCollection).toHaveBeenCalledExactlyOnceWith(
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

  it("clears both stored descriptions when the description is emptied", async () => {
    await editList(USER, "list1", { title: "Renamed", description: " " });

    expect(mocks.updateCollection).toHaveBeenCalledExactlyOnceWith(
      expect.anything(),
      expect.objectContaining({ description: null, shortDescription: null }),
      undefined,
    );
  });

  it("maps InvalidSwap conflict on editList and deletes lists cleanly", async () => {
    mocks.updateCollection.mockRejectedValueOnce(
      new WriteRejectedError("changed", [], { status: 400, code: "InvalidSwap" }),
    );
    expect(await editList(USER, "list1", { title: "X", description: "" })).toMatchObject({
      ok: false,
      reason: "conflict",
    });

    const deleted = await deleteList(USER, "list1");
    expect(deleted).toEqual({ ok: true, href: `/${USER}/workspace/lists`, indexed: true });
    expect(mocks.deleteCollection).toHaveBeenCalledWith(
      expect.anything(),
      { collection: { uri: LIST_URI } },
      undefined,
    );
  });
});

describe("addListItems & removeListItems", () => {
  it("filters unresolved and wrong-kind lines and adds only fitting items", async () => {
    mocks.getDid.mockImplementation(async (handle: string) =>
      handle === "alice.bsky.social" ? OTHER : null,
    );

    const res = await addListItems(USER, "list1", [
      "@alice.bsky.social",
      "not-a-valid-entry",
      ACTIVITY_URI,
      PROJECT_URI,
    ]);

    expect(res).toMatchObject({
      ok: true,
      added: 1,
      skipped: 0,
      unresolved: ["not-a-valid-entry"],
      wrongKind: ["@alice.bsky.social", PROJECT_URI],
    });
    expect(mocks.addCollectionItems).toHaveBeenCalledWith(
      expect.anything(),
      { collection: { uri: LIST_URI, cid: "bafylist" }, items: [{ uri: ACTIVITY_URI }] },
      undefined,
    );
  });

  it("short-circuits without calling the SDK when every valid item is already listed", async () => {
    mocks.getReadRepository.mockResolvedValueOnce(
      repoReturning({ type: "list:certs", items: [{ itemIdentifier: { uri: ACTIVITY_URI } }] }),
    );

    const res = await addListItems(USER, "list1", [ACTIVITY_URI]);

    expect(res).toMatchObject({ ok: true, added: 0, skipped: 1 });
    expect(mocks.addCollectionItems).not.toHaveBeenCalled();
  });

  it("leaves skipping an already listed item to the SDK when another one is new", async () => {
    const second = `at://${OTHER}/org.hypercerts.claim.activity/a2` as const;
    mocks.getReadRepository.mockResolvedValueOnce(
      repoReturning({ type: "list:certs", items: [{ itemIdentifier: { uri: ACTIVITY_URI } }] }),
    );
    mocks.addCollectionItems.mockResolvedValueOnce({ cid: "bafyadded", added: 1, skipped: 1 });

    const res = await addListItems(USER, "list1", [ACTIVITY_URI, second]);

    expect(res).toMatchObject({ ok: true, added: 1, skipped: 1 });
    expect(mocks.addCollectionItems).toHaveBeenCalledWith(
      expect.anything(),
      {
        collection: { uri: LIST_URI, cid: "bafylist" },
        items: [{ uri: ACTIVITY_URI }, { uri: second }],
      },
      undefined,
    );
  });

  it("writes nothing when no line fits the list", async () => {
    expect(await addListItems(USER, "list1", [PROJECT_URI])).toMatchObject({
      ok: true,
      added: 0,
      wrongKind: [PROJECT_URI],
    });
    expect(mocks.addCollectionItems).not.toHaveBeenCalled();
  });

  it("removes selected AT-URIs via removeCollectionItems", async () => {
    const res = await removeListItems(USER, "list1", [ACTIVITY_URI]);
    expect(res).toEqual({ ok: true, removed: 1, indexed: true });
    expect(mocks.removeCollectionItems).toHaveBeenCalledWith(
      expect.anything(),
      { collection: { uri: LIST_URI, cid: "bafylist" }, items: [{ uri: ACTIVITY_URI }] },
      undefined,
    );
  });
});

describe("addListItems on Endorsements lists", () => {
  beforeEach(() => {
    mocks.getIndexedEndorsementsOf.mockResolvedValue(new Map());
    mocks.findEndorsementDefinition.mockResolvedValue(ENDORSE_DEF);
    let n = 0;
    mocks.awardBadge.mockImplementation(async () => {
      n++;
      return { uri: awardUri(n), cid: `bafyaward${n}`, definition: { uri: ENDORSE_DEF } };
    });
  });

  it("batches existing-endorsement lookup in one call and only endorses missing accounts", async () => {
    const existing = `at://${USER}/app.certified.badge.award/existing` as const;
    mocks.getReadRepository.mockResolvedValueOnce(repoReturning(endorsementsListValue(0)));
    mocks.getIndexedEndorsementsOf.mockResolvedValueOnce(
      new Map([[OTHER, { uri: existing, cid: "bafyexisting" }]]),
    );

    const res = await addListItems(USER, "list1", [OTHER, SECOND]);

    expect(res).toMatchObject({ ok: true, added: 2 });
    expect(mocks.getIndexedEndorsementsOf).toHaveBeenCalledExactlyOnceWith(USER, [OTHER, SECOND]);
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

  it("writes neither awards nor list items when the endorsement index is unavailable", async () => {
    mocks.getReadRepository.mockResolvedValueOnce(repoReturning(endorsementsListValue(0)));
    mocks.getIndexedEndorsementsOf.mockRejectedValueOnce(new Error("Index unavailable"));
    expect((await addListItems(USER, "list1", [OTHER, SECOND])).ok).toBe(false);
    expect(mocks.awardBadge).not.toHaveBeenCalled();
    expect(mocks.addCollectionItems).not.toHaveBeenCalled();
  });

  // Each pasted account is an endorsement written, which one call must not hide.
  it("counts every new endorsement against 200 a minute, and writes none past that", async () => {
    mocks.getReadRepository.mockResolvedValue(repoReturning(endorsementsListValue(0)));
    const endorsementsCounted = (total: number) =>
      mocks.countInWindow.mockImplementation(async (name) =>
        name === `write:list-endorsement:${USER}` ? total : 1,
      );

    endorsementsCounted(201);
    expect(await addListItems(USER, "list1", [OTHER, SECOND])).toEqual(buildTooFastFailure());
    expect(mocks.countInWindow).toHaveBeenLastCalledWith(`write:list-endorsement:${USER}`, 60, 2);
    expect(mocks.awardBadge).not.toHaveBeenCalled();
    expect(mocks.addCollectionItems).not.toHaveBeenCalled();

    endorsementsCounted(200);
    expect(await addListItems(USER, "list1", [OTHER, SECOND])).toMatchObject({
      ok: true,
      added: 2,
    });
  });

  it("checks the 1000-item capacity limit before writing any endorsements", async () => {
    mocks.getReadRepository.mockResolvedValueOnce(repoReturning(endorsementsListValue(999)));

    const res = await addListItems(USER, "list1", [OTHER, SECOND]);

    expect(res).toMatchObject({ ok: false, reason: "invalid" });
    expect(mocks.awardBadge).not.toHaveBeenCalled();
    expect(mocks.addCollectionItems).not.toHaveBeenCalled();
  });

  it("returns unknown and expires written endorsement tags when a subsequent award fails", async () => {
    mocks.getReadRepository.mockResolvedValueOnce(repoReturning(endorsementsListValue(0)));
    mocks.awardBadge
      .mockResolvedValueOnce({
        uri: awardUri(1),
        cid: "bafyaward1",
        definition: { uri: ENDORSE_DEF },
      })
      .mockRejectedValueOnce(
        new WriteRejectedError("awardBadge", [], { status: 400, code: "InvalidRequest" }),
      );

    const res = await addListItems(USER, "list1", [OTHER, SECOND]);

    expect(res).toMatchObject({ ok: false, reason: "unknown" });
    expect(mocks.addCollectionItems).not.toHaveBeenCalled();
    expect(mocks.updateTag.mock.calls.flat()).toEqual(
      expect.arrayContaining([`endorsements:${OTHER}`, `endorsements:${USER}`]),
    );
  });

  it("returns unknown when adding to the list fails after endorsements were already written", async () => {
    mocks.getReadRepository.mockResolvedValueOnce(repoReturning(endorsementsListValue(0)));
    mocks.addCollectionItems.mockRejectedValueOnce(
      new WriteRejectedError("addCollectionItems", [], { status: 400, code: "InvalidRequest" }),
    );

    const res = await addListItems(USER, "list1", [OTHER]);

    expect(res).toMatchObject({ ok: false, reason: "unknown" });
  });

  it("returns invalid when the very first award is rejected because nothing was written", async () => {
    mocks.getReadRepository.mockResolvedValueOnce(repoReturning(endorsementsListValue(0)));
    mocks.awardBadge.mockRejectedValueOnce(
      new WriteRejectedError("awardBadge", [], { status: 400, code: "InvalidRequest" }),
    );

    const res = await addListItems(USER, "list1", [OTHER]);

    expect(res).toMatchObject({ ok: false, reason: "invalid" });
    expect(mocks.addCollectionItems).not.toHaveBeenCalled();
  });
});

describe("visitor list actions", () => {
  it("getListsForItem marks account DID inclusion across indexed Accounts lists", async () => {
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

    const res = await getListsForItem(USER, { kind: "Accounts", target: OTHER });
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

  it("setListMembership rejects project collections (non-lists) and wrong-kind items", async () => {
    mocks.getReadRepository.mockResolvedValueOnce(repoReturning({ type: "project", items: [] }));
    expect(
      await setListMembership(USER, "proj1", { kind: "Activities", target: ACTIVITY_URI }, true),
    ).toMatchObject({ ok: false, reason: "invalid" });

    expect(
      await setListMembership(USER, "list1", { kind: "Activities", target: PROJECT_URI }, true),
    ).toMatchObject({ ok: false, reason: "invalid" });
    expect(mocks.addCollectionItems).not.toHaveBeenCalled();
  });

  it("setListMembership adds and removes matching items in a typed list", async () => {
    expect(
      await setListMembership(USER, "list1", { kind: "Activities", target: ACTIVITY_URI }, true),
    ).toEqual({ ok: true, included: true, indexed: true });
    expect(mocks.addCollectionItems).toHaveBeenCalledWith(
      expect.anything(),
      { collection: { uri: LIST_URI, cid: "bafylist" }, items: [{ uri: ACTIVITY_URI }] },
      undefined,
    );

    mocks.getReadRepository.mockResolvedValueOnce(
      repoReturning({ type: "list:certs", items: [{ itemIdentifier: { uri: ACTIVITY_URI } }] }),
    );
    expect(
      await setListMembership(USER, "list1", { kind: "Activities", target: ACTIVITY_URI }, false),
    ).toEqual({ ok: true, included: false, indexed: true });
    expect(mocks.removeCollectionItems).toHaveBeenCalledWith(
      expect.anything(),
      { collection: { uri: LIST_URI, cid: "bafylist" }, items: [{ uri: ACTIVITY_URI }] },
      undefined,
    );
  });

  it("createListWithItem writes the list with its item, rejects wrong-kind targets, and maps WriteOutcomeUnknownError", async () => {
    expect(
      await createListWithItem(USER, { kind: "Activities", target: PROJECT_URI }, "Round 4"),
    ).toMatchObject({ ok: false, reason: "invalid" });
    expect(mocks.createCollection).not.toHaveBeenCalled();

    const ok = await createListWithItem(
      USER,
      { kind: "Activities", target: ACTIVITY_URI },
      "Round 4",
    );
    expect(ok).toEqual({
      ok: true,
      list: { uri: LIST_URI, rkey: "list1", title: "Round 4", itemCount: 1, included: true },
      indexed: true,
    });
    expect(mocks.createCollection).toHaveBeenCalledExactlyOnceWith(
      expect.anything(),
      { type: "list:certs", title: "Round 4", items: [{ uri: ACTIVITY_URI }] },
      undefined,
    );

    mocks.createCollection.mockRejectedValueOnce(new WriteOutcomeUnknownError("timeout", []));
    expect(
      await createListWithItem(USER, { kind: "Activities", target: ACTIVITY_URI }, "Round 5"),
    ).toMatchObject({ ok: false, reason: "unknown" });
  });
});

describe("removeAndDeleteEndorsements", () => {
  const LISTED_1 = `at://${USER}/app.certified.badge.award/a1` as const;
  const LISTED_2 = `at://${USER}/app.certified.badge.award/a2` as const;
  const UNLISTED = `at://${USER}/app.certified.badge.award/unlisted` as const;

  it("allows five bulk deletes a minute per user, and changes nothing past that", async () => {
    const batch51 = Array.from({ length: 51 }, (_, i) => ({
      uri: `at://${USER}/app.certified.badge.award/x${i}` as const,
    }));
    const bulkDeletesCounted = (total: number) =>
      mocks.countInWindow.mockImplementation(async (name) =>
        name === `write:list-bulk-delete:${USER}` ? total : 1,
      );
    mocks.getReadRepository.mockResolvedValue(repoReturning(endorsementsListValue(0)));

    bulkDeletesCounted(6);
    expect(await removeAndDeleteEndorsements(USER, "list1", batch51)).toEqual(
      buildTooFastFailure(),
    );
    expect(mocks.countInWindow.mock.calls).toEqual([
      [`write:${USER}`, 60, 1],
      [`write:list-bulk-delete:${USER}`, 60, 1],
    ]);
    expect(mocks.removeCollectionItems).not.toHaveBeenCalled();
    expect(mocks.deleteBadgeAward).not.toHaveBeenCalled();

    bulkDeletesCounted(5);
    expect(await removeAndDeleteEndorsements(USER, "list1", batch51)).toMatchObject({ ok: true });
  });

  it("refuses non-endorsement lists without deleting any awards", async () => {
    mocks.getReadRepository.mockResolvedValueOnce(
      repoReturning({ type: "list:projects", items: [{ itemIdentifier: { uri: LISTED_1 } }] }),
    );
    expect(await removeAndDeleteEndorsements(USER, "list1", [{ uri: LISTED_1 }])).toMatchObject({
      ok: false,
      reason: "invalid",
    });
    expect(mocks.deleteBadgeAward).not.toHaveBeenCalled();
  });

  it("deletes only own awards that are actually listed and ignores unlisted URIs", async () => {
    mocks.getReadRepository.mockResolvedValueOnce(
      repoReturning({ type: "list:endorsements", items: [{ itemIdentifier: { uri: LISTED_1 } }] }),
    );
    mocks.removeCollectionItems.mockResolvedValueOnce({ removed: 1, cid: "bafylist2" });

    const res = await removeAndDeleteEndorsements(USER, "list1", [
      { uri: LISTED_1, subjectDid: OTHER },
      { uri: UNLISTED },
    ]);

    expect(res).toEqual({ ok: true, removed: 1, deleted: 1, indexed: true });
    expect(mocks.deleteBadgeAward).toHaveBeenCalledExactlyOnceWith(
      expect.anything(),
      { award: { uri: LISTED_1 } },
      undefined,
    );
  });

  it("returns unknown when award deletion fails partway through after list removal", async () => {
    mocks.getReadRepository.mockResolvedValueOnce(
      repoReturning({
        type: "list:endorsements",
        items: [{ itemIdentifier: { uri: LISTED_1 } }, { itemIdentifier: { uri: LISTED_2 } }],
      }),
    );
    mocks.removeCollectionItems.mockResolvedValueOnce({ removed: 2, cid: "bafylist3" });
    mocks.deleteBadgeAward
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error("pds timeout"));

    const res = await removeAndDeleteEndorsements(USER, "list1", [
      { uri: LISTED_1 },
      { uri: LISTED_2 },
    ]);

    expect(res).toMatchObject({ ok: false, reason: "unknown" });
  });
});
