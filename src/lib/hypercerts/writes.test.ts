import { type LexMap, parseCid, type TypedBlobRef } from "@atproto/lex";
import type { OAuthSession } from "@atproto/oauth-client-node";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CgsAuthError } from "@/lib/cgs";
import {
  addItemsToList,
  deleteActivityRecord,
  deleteAttachmentRecord,
  deleteBadgeAward,
  deleteCollectionRecord,
  deleteProjectRecord,
  findEndorsementDefinition,
  getAttachmentForEditing,
  organizationRepository,
  ownRepository,
  patchOrganization,
  patchProfile,
  type Repository,
  removeItemsFromList,
  updateActivityRecord,
  updateAttachmentRecord,
  updateListDetails,
  updateProjectRecord,
  WriteError,
} from "./writes";

const user = "did:plc:ewvi7nxzyoun6zhxrhs64oiz";
const org = "did:plc:aaaaaaaaaaaaaaaaaaaaaaaa";
const ORG_PDS = "https://org-pds.example";
const CURRENT_CID = "bafyreicuwa5tbxixg3bh5r32w7kve4r4cuzdg6xtf5zqr3ovhm7m7psm44";
const NEW = { displayName: "New", description: "" };

// The organization's PDS address, resolved through the cached identity helper.
vi.mock("@/lib/identity", () => ({
  getPdsUrl: async () => ORG_PDS,
  safeFetch: (input: RequestInfo | URL, init?: RequestInit) => fetch(input, init),
}));

const storedProfile = (did: string) => ({
  uri: `at://${did}/app.certified.actor.profile/self`,
  cid: CURRENT_CID,
  value: {
    $type: "app.certified.actor.profile",
    displayName: "Old",
    createdAt: "2026-01-01T00:00:00.000Z",
  },
});

/** A session whose PDS answers with `respond` (service-auth tokens by default). */
function fakeSession(respond?: (url: URL, init?: RequestInit) => Response) {
  return {
    did: user,
    fetchHandler: async (path: string, init?: RequestInit) => {
      const url = new URL(path, "https://pds.example");
      return respond?.(url, init) ?? Response.json({ token: "token" });
    },
  } as unknown as OAuthSession;
}

const failureOf = (promise: Promise<unknown>) =>
  promise.then(
    () => undefined,
    (err) => err,
  );

describe("organization writes through CGS", () => {
  const requests: Request[] = [];
  let cgsAnswer: () => Response | Promise<Response>;

  beforeEach(() => {
    requests.length = 0;
    cgsAnswer = () =>
      Response.json({ uri: `at://${org}/app.certified.actor.profile/self`, cid: "bafynew" });
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input, init);
      requests.push(request);
      return new URL(request.url).origin === ORG_PDS
        ? Response.json(storedProfile(org))
        : cgsAnswer();
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("reads the organization's PDS and writes through CGS with repo and a putRecord token", async () => {
    const minted: URL[] = [];
    const session = fakeSession((url) => {
      minted.push(url);
      return Response.json({ token: "token" });
    });
    const repo = await organizationRepository(session, org);
    expect(await patchProfile(repo, NEW, CURRENT_CID)).toMatchObject({
      cid: "bafynew",
      displayName: "New",
    });

    const [read, write] = requests;
    expect(new URL(read.url).origin).toBe(ORG_PDS);
    expect(new URL(read.url).searchParams.get("repo")).toBe(org);
    expect(write.url).toBe("https://groups.certified.app/xrpc/app.certified.group.repo.putRecord");
    expect(write.headers.get("authorization")).toBe("Bearer token");
    expect(minted.map((url) => url.searchParams.get("lxm"))).toEqual([
      "app.certified.group.repo.putRecord",
    ]);
    expect(await write.json()).toMatchObject({
      repo: org,
      collection: "app.certified.actor.profile",
      rkey: "self",
      swapRecord: CURRENT_CID,
      record: { displayName: "New", createdAt: "2026-01-01T00:00:00.000Z" },
    });
  });

  it("refuses to write when the profile changed since it was loaded", async () => {
    const repo = await organizationRepository(fakeSession(), org);
    const err = await failureOf(patchProfile(repo, NEW, "bafyolder"));
    expect(err).toMatchObject({ name: "WriteError", reason: "conflict" });
    expect(requests).toHaveLength(1);
  });

  it("reports CGS refusing the user's role as forbidden", async () => {
    cgsAnswer = () => Response.json({ error: "Forbidden", message: "No" }, { status: 403 });
    const repo = await organizationRepository(fakeSession(), org);
    const err = await failureOf(patchProfile(repo, NEW, CURRENT_CID));
    expect(err).toMatchObject({ name: "WriteError", reason: "forbidden" });
  });

  it("reports a 5xx from CGS as an unknown outcome, never as a refusal", async () => {
    cgsAnswer = () => Response.json({ error: "UpstreamFailure" }, { status: 502 });
    const repo = await organizationRepository(fakeSession(), org);
    const err = await failureOf(patchProfile(repo, NEW, CURRENT_CID));
    expect(err).toMatchObject({ name: "WriteError", reason: "unknown" });
  });

  it("reports a write that got no answer as an unknown outcome", async () => {
    cgsAnswer = () => Promise.reject(new TypeError("fetch failed"));
    const repo = await organizationRepository(fakeSession(), org);
    const err = await failureOf(patchProfile(repo, NEW, CURRENT_CID));
    expect(err).toMatchObject({ name: "WriteError", reason: "unknown" });
  });

  it("reports a success answer it can't read as an unknown outcome", async () => {
    cgsAnswer = () => new Response("<html>gateway</html>", { status: 200 });
    const repo = await organizationRepository(fakeSession(), org);
    const err = await failureOf(patchProfile(repo, NEW, CURRENT_CID));
    expect(err).toMatchObject({ name: "WriteError", reason: "unknown" });
  });

  it("reports a token the PDS wouldn't mint as never sent, not as unknown", async () => {
    const session = fakeSession(() => Response.json({ error: "AuthRequired" }, { status: 401 }));
    const repo = await organizationRepository(session, org);
    const err = await failureOf(patchProfile(repo, NEW, CURRENT_CID));
    expect(err).toBeInstanceOf(CgsAuthError);
    expect(requests.some((r) => r.url.includes("groups.certified.app"))).toBe(false);
  });
});

describe("own-repository writes", () => {
  it("treats a refused first-profile create as a conflict when a profile now exists", async () => {
    let reads = 0;
    const session = fakeSession((url) => {
      if (url.pathname.endsWith("getRecord")) {
        return reads++ === 0
          ? Response.json({ error: "RecordNotFound" }, { status: 400 })
          : Response.json(storedProfile(user));
      }
      return Response.json({ error: "InvalidRequest", message: "exists" }, { status: 400 });
    });
    const err = await failureOf(patchProfile(ownRepository(session), NEW, null));
    expect(err).toBeInstanceOf(WriteError);
    expect(err).toMatchObject({ reason: "conflict" });
  });
});

describe("findEndorsementDefinition", () => {
  const defRecord = (
    rkey: string,
    overrides: Record<string, unknown> = {},
    did: string = user,
  ) => ({
    uri: `at://${did}/app.certified.badge.definition/${rkey}`,
    cid: `bafy${rkey}`,
    value: {
      $type: "app.certified.badge.definition",
      badgeType: "endorsement",
      title: "Endorsement",
      createdAt: "2026-06-01T00:00:00.000Z",
      ...overrides,
    },
  });

  function repoListing(
    pages: { records: ReturnType<typeof defRecord>[]; cursor?: string }[],
    did: string = user,
  ): Repository {
    let page = 0;
    return {
      did: did as Repository["did"],
      getRecord: async () => null,
      listRecords: async () => pages[page++] ?? { records: [] },
      putRecord: async () => ({ uri: "", cid: "" }),
      createRecord: async () => ({ uri: "", cid: "" }),
      deleteRecord: async () => {},
    };
  }

  it("returns null when the repository has no matching Endorsement definition", async () => {
    const repo = repoListing([
      {
        records: [
          defRecord("custom", { title: "Trusted Evaluator" }),
          defRecord("lowercase", { title: "endorsement" }),
          defRecord("other-type", { badgeType: "recognition", title: "Endorsement" }),
          defRecord("disallowed", { allowedIssuers: [{ did: org }] }),
          defRecord("empty-issuers", { allowedIssuers: [] }),
          defRecord("invalid", { createdAt: "not-a-datetime" }),
        ],
      },
    ]);
    expect(await findEndorsementDefinition(repo)).toBeNull();
  });

  it("matches title 'Endorsement' and badgeType 'endorsement' across pages, picking the oldest", async () => {
    const repo = repoListing([
      {
        records: [
          defRecord("custom", {
            title: "Trusted Evaluator",
            createdAt: "2025-01-01T00:00:00.000Z",
          }),
          defRecord("newer", { createdAt: "2026-08-01T00:00:00.000Z" }),
        ],
        cursor: "page2",
      },
      {
        records: [
          defRecord("older", {
            createdAt: "2026-02-01T00:00:00.000Z",
            allowedIssuers: [{ did: user }],
          }),
        ],
      },
    ]);
    expect(await findEndorsementDefinition(repo)).toBe(
      `at://${user}/app.certified.badge.definition/older`,
    );
  });
});

describe("deleteBadgeAward", () => {
  const requests: Request[] = [];
  let cgsAnswer: () => Response | Promise<Response>;

  beforeEach(() => {
    requests.length = 0;
    cgsAnswer = () => Response.json({});
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input, init);
      requests.push(request);
      return cgsAnswer();
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("deletes an organization's award through CGS with a deleteRecord service-auth token", async () => {
    const minted: URL[] = [];
    const session = fakeSession((url) => {
      minted.push(url);
      return Response.json({ token: "token" });
    });
    const repo = await organizationRepository(session, org);
    await deleteBadgeAward(repo, "3k2a4b5c");

    // The award is read first (for its badge), then deleted through CGS.
    const deletes = requests.filter((request) => request.url.startsWith("https://groups."));
    expect(deletes).toHaveLength(1);
    expect(deletes[0].url).toBe(
      "https://groups.certified.app/xrpc/app.certified.group.repo.deleteRecord",
    );
    expect(minted.map((url) => url.searchParams.get("lxm"))).toEqual([
      "app.certified.group.repo.deleteRecord",
    ]);
    expect(await deletes[0].json()).toEqual({
      repo: org,
      collection: "app.certified.badge.award",
      rkey: "3k2a4b5c",
    });
  });

  it("returns the badge definition the deleted award pointed at", async () => {
    const badge = `at://${org}/app.certified.badge.definition/def1`;
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input, init);
      return new URL(request.url).origin === ORG_PDS
        ? Response.json({
            uri: `at://${org}/app.certified.badge.award/3k2a4b5c`,
            cid: CURRENT_CID,
            value: { badge: { uri: badge, cid: CURRENT_CID } },
          })
        : Response.json({});
    });
    const repo = await organizationRepository(fakeSession(), org);
    expect(await deleteBadgeAward(repo, "3k2a4b5c")).toBe(badge);
  });

  it("treats an already-deleted award (RecordNotFound) as a no-op", async () => {
    const session = fakeSession(() =>
      Response.json({ error: "RecordNotFound", message: "missing" }, { status: 400 }),
    );
    await expect(deleteBadgeAward(ownRepository(session), "3k2a4b5c")).resolves.toBeNull();
  });

  it("maps CGS 403 to forbidden and 5xx to unknown", async () => {
    const repo = await organizationRepository(fakeSession(), org);
    cgsAnswer = () => Response.json({ error: "Forbidden" }, { status: 403 });
    expect(await failureOf(deleteBadgeAward(repo, "3k2a4b5c"))).toMatchObject({
      name: "WriteError",
      reason: "forbidden",
    });
    cgsAnswer = () => Response.json({ error: "UpstreamFailure" }, { status: 502 });
    expect(await failureOf(deleteBadgeAward(repo, "3k2a4b5c"))).toMatchObject({
      name: "WriteError",
      reason: "unknown",
    });
  });

  it("treats CGS 403 as a no-op when the record is already absent on the org PDS", async () => {
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input, init);
      return new URL(request.url).origin === ORG_PDS
        ? Response.json({ error: "RecordNotFound" }, { status: 400 })
        : Response.json({ error: "Forbidden" }, { status: 403 });
    });
    const repo = await organizationRepository(fakeSession(), org);
    await expect(deleteBadgeAward(repo, "gone")).resolves.toBeNull();
    await expect(deleteCollectionRecord(repo, "gone")).resolves.toBeUndefined();
  });
});

describe("list record mutations", () => {
  const existingCollection = (items: { itemIdentifier: { uri: string; cid: string } }[] = []) => ({
    cid: CURRENT_CID,
    value: {
      $type: "org.hypercerts.collection",
      title: "Round 3",
      type: "list:certs",
      createdAt: "2026-01-01T00:00:00.000Z",
      ...(items.length > 0 && { items }),
    } as Record<string, unknown>,
  });

  function mockRepo(current: ReturnType<typeof existingCollection> | null) {
    const putRecord = vi.fn(async () => ({
      uri: `at://${user}/org.hypercerts.collection/list1`,
      cid: "bafyupdated",
    }));
    const deleteRecord = vi.fn(async () => {});
    const repo: Repository = {
      did: user,
      getRecord: async () => current as { cid: string; value: LexMap } | null,
      listRecords: async () => ({ records: [] }),
      putRecord,
      createRecord: async () => ({ uri: "", cid: "" }),
      deleteRecord,
    };
    return { repo, putRecord, deleteRecord };
  }

  it("updates title and description with compare-and-swap CID", async () => {
    const { repo, putRecord } = mockRepo(existingCollection());
    const saved = await updateListDetails(repo, "list1", {
      title: "Renamed",
      description: "New notes",
    });
    expect(saved.cid).toBe("bafyupdated");
    expect(putRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Renamed",
        type: "list:certs",
        description: { $type: "org.hypercerts.defs#descriptionString", value: "New notes" },
      }),
      "list1",
      CURRENT_CID,
    );
  });

  it("deduplicates added items and removes only matching item URIs", async () => {
    const a1 = { uri: `at://${user}/org.hypercerts.claim.activity/a1`, cid: CURRENT_CID };
    const a2 = { uri: `at://${user}/org.hypercerts.claim.activity/a2`, cid: CURRENT_CID };
    const { repo, putRecord } = mockRepo(existingCollection([{ itemIdentifier: a1 }]));

    const added = await addItemsToList(repo, "list1", [a1, a2]);
    expect(added).toMatchObject({ added: 1, skipped: 1 });
    expect(putRecord).toHaveBeenCalledWith(
      expect.objectContaining({ items: [{ itemIdentifier: a1 }, { itemIdentifier: a2 }] }),
      "list1",
      CURRENT_CID,
    );

    const { repo: repo2, putRecord: put2 } = mockRepo(
      existingCollection([{ itemIdentifier: a1 }, { itemIdentifier: a2 }]),
    );
    const removed = await removeItemsFromList(repo2, "list1", new Set([a1.uri]));
    expect(removed).toMatchObject({ removed: 1 });
    expect(put2).toHaveBeenCalledWith(
      expect.objectContaining({ items: [{ itemIdentifier: a2 }] }),
      "list1",
      CURRENT_CID,
    );
  });

  it("refuses to edit, mutate, or delete a project collection through list helpers", async () => {
    const project = {
      cid: CURRENT_CID,
      value: {
        $type: "org.hypercerts.collection",
        title: "Real Project",
        type: "project",
        createdAt: "2026-01-01T00:00:00.000Z",
      },
    };
    const { repo, putRecord, deleteRecord } = mockRepo(project);
    const ref = { uri: `at://${user}/org.hypercerts.claim.activity/a1`, cid: CURRENT_CID };

    expect(
      await failureOf(updateListDetails(repo, "proj1", { title: "X", description: "" })),
    ).toMatchObject({
      name: "WriteError",
      reason: "invalid",
    });
    expect(await failureOf(addItemsToList(repo, "proj1", [ref]))).toMatchObject({
      name: "WriteError",
      reason: "invalid",
    });
    expect(await failureOf(removeItemsFromList(repo, "proj1", new Set([ref.uri])))).toMatchObject({
      name: "WriteError",
      reason: "invalid",
    });
    expect(await failureOf(deleteCollectionRecord(repo, "proj1"))).toMatchObject({
      name: "WriteError",
      reason: "invalid",
    });
    expect(putRecord).not.toHaveBeenCalled();
    expect(deleteRecord).not.toHaveBeenCalled();
  });
});

describe("patchProfile and patchOrganization", () => {
  const BLOB_REF: TypedBlobRef = {
    $type: "blob",
    ref: parseCid("bafkreihdwdcefgh4dqkjv67uzcmw7ojee6xedzdetojuzjevtenxquvyku"),
    mimeType: "image/png",
    size: 1234,
  };

  function makeRepo(current: { cid: string; value: LexMap } | null) {
    const putRecord = vi.fn(async (_record: LexMap, _rkey: string, _swap?: string) => ({
      uri: `at://${user}/app.certified.actor.profile/self`,
      cid: "bafypatched",
    }));
    const createRecord = vi.fn(async () => ({
      uri: `at://${user}/app.certified.actor.organization/self`,
      cid: "bafycreated",
    }));
    const repo: Repository = {
      did: user,
      getRecord: async () => current,
      listRecords: async () => ({ records: [] }),
      putRecord,
      createRecord,
      deleteRecord: async () => {},
    };
    return { repo, putRecord, createRecord };
  }

  it("patches selected profile fields while preserving untouched fields and supporting blob set/clear", async () => {
    const { repo, putRecord } = makeRepo({
      cid: CURRENT_CID,
      value: {
        $type: "app.certified.actor.profile",
        displayName: "Keep Me",
        pronouns: "they/them",
        createdAt: "2026-01-01T00:00:00.000Z",
      },
    });

    const saved = await patchProfile(
      repo,
      { website: "https://example.org", langs: ["en", "sv"], avatar: BLOB_REF },
      CURRENT_CID,
    );

    expect(saved.cid).toBe("bafypatched");
    expect(saved.displayName).toBe("Keep Me");
    expect(saved.pronouns).toBe("they/them");
    expect(saved.website).toBe("https://example.org");
    expect(saved.langs).toEqual(["en", "sv"]);
    expect(saved.avatarUrl).toContain(
      "bafkreihdwdcefgh4dqkjv67uzcmw7ojee6xedzdetojuzjevtenxquvyku",
    );
    expect(putRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        displayName: "Keep Me",
        pronouns: "they/them",
        website: "https://example.org",
        langs: ["en", "sv"],
        avatar: { $type: "org.hypercerts.defs#smallImage", image: BLOB_REF },
      }),
      "self",
      CURRENT_CID,
    );
  });

  it("refuses patchProfile on compare-and-swap CID mismatch", async () => {
    const { repo, putRecord } = makeRepo({
      cid: CURRENT_CID,
      value: { $type: "app.certified.actor.profile", createdAt: "2026-01-01T00:00:00.000Z" },
    });
    const err = await failureOf(patchProfile(repo, { pronouns: "she/her" }, "bafystale"));
    expect(err).toMatchObject({ name: "WriteError", reason: "conflict" });
    expect(putRecord).not.toHaveBeenCalled();
  });

  it("creates an organization record with foundedDate, urls, longDescription, visibility, and logo", async () => {
    const { repo, createRecord } = makeRepo(null);
    const saved = await patchOrganization(
      repo,
      {
        legalName: "Forest Collective",
        publicEmail: "hello@forest.org",
        organizationType: ["nonprofit", "community"],
        foundedDate: "2021-05-10",
        urls: [{ url: "https://forest.org/donate", label: "Donate" }],
        longDescription: "Long form mission statement.",
        visibility: "unlisted",
        langs: ["en"],
        logo: BLOB_REF,
      },
      null,
    );

    expect(saved).toMatchObject({
      exists: true,
      cid: "bafycreated",
      legalName: "Forest Collective",
      publicEmail: "hello@forest.org",
      organizationType: ["nonprofit", "community"],
      foundedDate: "2021-05-10",
      urls: [{ url: "https://forest.org/donate", label: "Donate" }],
      longDescription: "Long form mission statement.",
      visibility: "unlisted",
      langs: ["en"],
    });
    expect(createRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        $type: "app.certified.actor.organization",
        legalName: "Forest Collective",
        foundedDate: "2021-05-10T00:00:00.000Z",
        longDescription: {
          $type: "org.hypercerts.defs#descriptionString",
          value: "Long form mission statement.",
        },
        visibility: "unlisted",
        logo: { $type: "org.hypercerts.defs#smallImage", image: BLOB_REF },
      }),
      "self",
    );
  });

  it("adds and removes additionalLocations while preventing duplication with primary location", async () => {
    const primary = {
      uri: `at://${user}/app.certified.location/loc1`,
      cid: "bafyreicuwa5tbxixg3bh5r32w7kve4r4cuzdg6xtf5zqr3ovhm7m7psm44",
    };
    const branch = {
      uri: `at://${user}/app.certified.location/loc2`,
      cid: "bafkreibme22gw2h7y2h7tg2fhqotaqjucnbc24deqo72b6mkl2egezxhvy",
    };
    const { repo, putRecord } = makeRepo({
      cid: "bafyorg1",
      value: {
        $type: "app.certified.actor.organization",
        createdAt: "2026-01-01T00:00:00.000Z",
        location: primary,
      },
    });

    const added = await patchOrganization(repo, { addAdditionalLocation: branch }, "bafyorg1");
    expect(added.additionalLocationUris).toEqual([branch.uri]);
    expect(putRecord).toHaveBeenLastCalledWith(
      expect.objectContaining({
        location: primary,
        additionalLocations: [branch],
      }),
      "self",
      "bafyorg1",
    );

    await expect(
      patchOrganization(repo, { addAdditionalLocation: primary }, "bafyorg1"),
    ).rejects.toMatchObject({ reason: "invalid" });

    const { repo: repoWithBranch } = makeRepo({
      cid: "bafyorg2",
      value: {
        $type: "app.certified.actor.organization",
        createdAt: "2026-01-01T00:00:00.000Z",
        location: primary,
        additionalLocations: [branch],
      },
    });
    const removed = await patchOrganization(
      repoWithBranch,
      { removeAdditionalLocationUri: branch.uri },
      "bafyorg2",
    );
    expect(removed.additionalLocationUris).toEqual([]);
  });
});

describe("attachment (update) record mutations", () => {
  const IMAGE_BLOB_1: TypedBlobRef = {
    $type: "blob",
    ref: parseCid("bafkreibme22gw2h7y2h7tg2fhqotaqjucnbc24deqo72b6mkl2egezxhvy"),
    mimeType: "image/jpeg",
    size: 1234,
  };
  const IMAGE_BLOB_2: TypedBlobRef = {
    $type: "blob",
    ref: parseCid("bafkreihdwdcefgh4dqkjv67uzcmw7ojee6xedzdetojuzjevtenxquvyku"),
    mimeType: "image/png",
    size: 2048,
  };
  const PDF_BLOB: TypedBlobRef = {
    $type: "blob",
    ref: parseCid("bafkreigaknpexyvxt76zgkitavbwx6ejgfheup5oybpm77f3pxzrvwpfdi"),
    mimeType: "application/pdf",
    size: 4096,
  };

  function mockAttachmentRepo(current: { cid: string; value: LexMap } | null) {
    const putRecord = vi.fn(async () => ({
      uri: `at://${user}/org.hypercerts.context.attachment/upd1`,
      cid: "bafyupdated",
    }));
    const deleteRecord = vi.fn(async () => {});
    const repo: Repository = {
      did: user,
      getRecord: async () => current,
      listRecords: async () => ({ records: [] }),
      putRecord,
      createRecord: async () => ({ uri: "", cid: "" }),
      deleteRecord,
    };
    return { repo, putRecord, deleteRecord };
  }

  it("extracts editable fields, images, links, and parses inline Leaflet linearDocument descriptions", async () => {
    const { repo } = mockAttachmentRepo({
      cid: CURRENT_CID,
      value: {
        $type: "org.hypercerts.context.attachment",
        title: "Field report",
        contentType: "update",
        shortDescription: "Short summary",
        description: { $type: "pub.leaflet.pages.linearDocument", blocks: [] },
        content: [
          { $type: "org.hypercerts.defs#smallBlob", blob: IMAGE_BLOB_1 },
          { $type: "org.hypercerts.defs#smallBlob", blob: PDF_BLOB },
          { $type: "org.hypercerts.defs#uri", uri: "https://example.org/data" },
        ],
        createdAt: "2026-01-01T00:00:00.000Z",
      },
    });

    const editable = await getAttachmentForEditing(repo, "upd1");
    expect(editable).toEqual({
      cid: CURRENT_CID,
      title: "Field report",
      shortDescription: "Short summary",
      description: { $type: "pub.leaflet.pages.linearDocument", blocks: [] },
      descriptionReadOnly: false,
      images: [
        {
          cid: "bafkreibme22gw2h7y2h7tg2fhqotaqjucnbc24deqo72b6mkl2egezxhvy",
          thumbnailUrl: `https://cdn.bsky.app/img/feed_thumbnail/plain/${user}/bafkreibme22gw2h7y2h7tg2fhqotaqjucnbc24deqo72b6mkl2egezxhvy@jpeg`,
        },
      ],
      links: ["https://example.org/data"],
    });
  });

  it("flags unknown external description refs as read-only", async () => {
    const { repo } = mockAttachmentRepo({
      cid: CURRENT_CID,
      value: {
        $type: "org.hypercerts.context.attachment",
        title: "External report",
        contentType: "update",
        description: {
          $type: "com.atproto.repo.strongRef",
          uri: `at://${user}/pub.leaflet.document/doc1`,
          cid: "bafydoc",
        },
        createdAt: "2026-01-01T00:00:00.000Z",
      },
    });

    const editable = await getAttachmentForEditing(repo, "upd1");
    expect(editable?.descriptionReadOnly).toBe(true);
    expect(editable?.description).toBe("");
  });

  it("rejects stale CIDs with WriteError('conflict') before writing", async () => {
    const { repo, putRecord } = mockAttachmentRepo({
      cid: CURRENT_CID,
      value: {
        $type: "org.hypercerts.context.attachment",
        title: "Old",
        contentType: "update",
        createdAt: "2026-01-01T00:00:00.000Z",
      },
    });

    const err = await failureOf(
      updateAttachmentRecord(repo, "upd1", "bafystale", {
        title: "New",
        shortDescription: "",
        description: "",
        keptImageCids: new Set(),
        addedImages: [],
        links: [],
      }),
    );
    expect(err).toMatchObject({ name: "WriteError", reason: "conflict" });
    expect(putRecord).not.toHaveBeenCalled();
  });

  it("preserves subjects, read-only descriptions, and non-image blobs when saving edits", async () => {
    const subjects = [{ uri: `at://${user}/org.hypercerts.collection/proj1`, cid: CURRENT_CID }];
    const leafletDoc = { $type: "pub.leaflet.pages.linearDocument", blocks: [] };
    const { repo, putRecord } = mockAttachmentRepo({
      cid: CURRENT_CID,
      value: {
        $type: "org.hypercerts.context.attachment",
        title: "Old title",
        contentType: "update",
        subjects,
        description: leafletDoc,
        content: [
          { $type: "org.hypercerts.defs#smallBlob", blob: IMAGE_BLOB_1 },
          { $type: "org.hypercerts.defs#smallBlob", blob: PDF_BLOB },
          { $type: "org.hypercerts.defs#uri", uri: "https://example.org/old" },
        ],
        createdAt: "2026-01-01T00:00:00.000Z",
      },
    });

    await updateAttachmentRecord(repo, "upd1", CURRENT_CID, {
      title: "Updated title",
      shortDescription: "New summary",
      // Omitting description keeps read-only Leaflet doc intact.
      keptImageCids: new Set(),
      addedImages: [IMAGE_BLOB_2],
      links: ["https://example.org/new"],
    });

    expect(putRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Updated title",
        contentType: "update",
        shortDescription: "New summary",
        subjects,
        description: leafletDoc,
        content: [
          { $type: "org.hypercerts.defs#smallBlob", blob: PDF_BLOB },
          { $type: "org.hypercerts.defs#smallBlob", blob: IMAGE_BLOB_2 },
          { $type: "org.hypercerts.defs#uri", uri: "https://example.org/new" },
        ],
      }),
      "upd1",
      CURRENT_CID,
    );
  });

  it("deletes an attachment record by rkey", async () => {
    const { repo, deleteRecord } = mockAttachmentRepo(null);
    await deleteAttachmentRecord(repo, "upd1");
    expect(deleteRecord).toHaveBeenCalledWith("org.hypercerts.context.attachment", "upd1");
  });
});

describe("activity & project record mutations", () => {
  const BLOB: TypedBlobRef = {
    $type: "blob",
    ref: parseCid("bafkreibme22gw2h7y2h7tg2fhqotaqjucnbc24deqo72b6mkl2egezxhvy"),
    mimeType: "image/jpeg",
    size: 1234,
  };

  function mockWorkRepo(
    collectionNsid: string,
    rkey: string,
    current: { cid: string; value: LexMap } | null,
  ) {
    const putRecord = vi.fn(async () => ({
      uri: `at://${user}/${collectionNsid}/${rkey}`,
      cid: "bafyupdated",
    }));
    const deleteRecord = vi.fn(async () => {});
    const repo: Repository = {
      did: user,
      getRecord: async () => current,
      listRecords: async () => ({ records: [] }),
      putRecord,
      createRecord: async () => ({ uri: "", cid: "" }),
      deleteRecord,
    };
    return { repo, putRecord, deleteRecord };
  }

  it("updates an activity with CAS while preserving CEL scope, Leaflet description, linked contributors, extra locations, and rights", async () => {
    const linkedContributor = {
      contributorIdentity: {
        $type: "com.atproto.repo.strongRef",
        uri: `at://${user}/org.hypercerts.claim.contributorInformation/c1`,
        cid: CURRENT_CID,
      },
      contributionWeight: "2",
    };
    const loc1 = { uri: `at://${user}/app.certified.location/l1`, cid: CURRENT_CID };
    const loc2 = { uri: `at://${user}/app.certified.location/l2`, cid: CURRENT_CID };
    const newLoc = { uri: `at://${user}/app.certified.location/l3`, cid: CURRENT_CID };
    const rights = { uri: `at://${user}/org.hypercerts.claim.rights/r1`, cid: CURRENT_CID };
    const celScope = {
      $type: "org.hypercerts.workscope.cel",
      expression: "true",
      usedTags: [],
      version: "v1",
      createdAt: "2026-01-01T00:00:00.000Z",
    };
    const leaflet = { $type: "pub.leaflet.pages.linearDocument", blocks: [] };

    const { repo, putRecord } = mockWorkRepo("org.hypercerts.claim.activity", "act1", {
      cid: CURRENT_CID,
      value: {
        $type: "org.hypercerts.claim.activity",
        title: "Old title",
        shortDescription: "Old summary",
        description: leaflet,
        workScope: celScope,
        startDate: "2026-03-01T12:34:56Z",
        endDate: "2026-03-10T00:00:00Z",
        contributors: [
          {
            contributorIdentity: {
              $type: "org.hypercerts.claim.activity#contributorIdentity",
              identity: user,
            },
          },
          linkedContributor,
        ],
        locations: [loc1, loc2],
        rights,
        createdAt: "2026-01-01T00:00:00.000Z",
      },
    });

    await updateActivityRecord(repo, "act1", CURRENT_CID, {
      title: "New title",
      shortDescription: "New summary",
      startDate: "2026-03-01",
      endDate: "2026-03-15",
      contributors: [{ identity: org, role: "Lead", share: "1" }],
      image: BLOB,
      location: newLoc,
    });

    expect(putRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "New title",
        shortDescription: "New summary",
        description: leaflet,
        workScope: celScope,
        startDate: "2026-03-01T12:34:56Z",
        endDate: "2026-03-15T00:00:00Z",
        rights,
        image: { $type: "org.hypercerts.defs#smallImage", image: BLOB },
        contributors: [
          {
            contributorIdentity: {
              $type: "org.hypercerts.claim.activity#contributorIdentity",
              identity: org,
            },
            contributionDetails: {
              $type: "org.hypercerts.claim.activity#contributorRole",
              role: "Lead",
            },
            contributionWeight: "1",
          },
          linkedContributor,
        ],
        locations: [newLoc, loc2],
      }),
      "act1",
      CURRENT_CID,
    );
  });

  it("rejects stale CID on updateActivityRecord and updateProjectRecord", async () => {
    const { repo: actRepo, putRecord: actPut } = mockWorkRepo(
      "org.hypercerts.claim.activity",
      "act1",
      {
        cid: CURRENT_CID,
        value: {
          $type: "org.hypercerts.claim.activity",
          title: "Old",
          shortDescription: "Old",
          createdAt: "2026-01-01T00:00:00.000Z",
        },
      },
    );
    expect(
      await failureOf(
        updateActivityRecord(actRepo, "act1", "bafystale", {
          title: "New title",
          shortDescription: "New summary",
          startDate: "",
          endDate: "",
          contributors: [],
        }),
      ),
    ).toMatchObject({ name: "WriteError", reason: "conflict" });
    expect(actPut).not.toHaveBeenCalled();

    const { repo: projRepo, putRecord: projPut } = mockWorkRepo(
      "org.hypercerts.collection",
      "proj1",
      {
        cid: CURRENT_CID,
        value: {
          $type: "org.hypercerts.collection",
          type: "project",
          title: "Old project",
          createdAt: "2026-01-01T00:00:00.000Z",
        },
      },
    );
    expect(
      await failureOf(
        updateProjectRecord(projRepo, "proj1", "bafystale", {
          title: "New project",
          shortDescription: "",
          activities: [],
        }),
      ),
    ).toMatchObject({ name: "WriteError", reason: "conflict" });
    expect(projPut).not.toHaveBeenCalled();
  });

  it("updates a project preserving non-activity items and existing activity weights, and rejects lists", async () => {
    const actUri = `at://${user}/org.hypercerts.claim.activity/a1`;
    const featureItem = {
      itemIdentifier: { uri: `at://${user}/org.hypercerts.entity.feature/f1`, cid: CURRENT_CID },
    };
    const { repo, putRecord } = mockWorkRepo("org.hypercerts.collection", "proj1", {
      cid: CURRENT_CID,
      value: {
        $type: "org.hypercerts.collection",
        type: "project",
        title: "Old project",
        items: [{ itemIdentifier: { uri: actUri, cid: "bafyold" }, itemWeight: "3" }, featureItem],
        createdAt: "2026-01-01T00:00:00.000Z",
      },
    });

    await updateProjectRecord(repo, "proj1", CURRENT_CID, {
      title: "Updated project",
      shortDescription: "Summary",
      description: "Details",
      banner: BLOB,
      activities: [{ uri: actUri, cid: CURRENT_CID }],
      location: null,
    });

    expect(putRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Updated project",
        type: "project",
        shortDescription: "Summary",
        description: { $type: "org.hypercerts.defs#descriptionString", value: "Details" },
        banner: { $type: "org.hypercerts.defs#largeImage", image: BLOB },
        items: [
          { itemIdentifier: { uri: actUri, cid: CURRENT_CID }, itemWeight: "3" },
          featureItem,
        ],
      }),
      "proj1",
      CURRENT_CID,
    );

    const { repo: listRepo, deleteRecord } = mockWorkRepo("org.hypercerts.collection", "list1", {
      cid: CURRENT_CID,
      value: {
        $type: "org.hypercerts.collection",
        type: "list:projects",
        title: "My list",
        createdAt: "2026-01-01T00:00:00.000Z",
      },
    });
    expect(await failureOf(deleteProjectRecord(listRepo, "list1"))).toMatchObject({
      name: "WriteError",
      reason: "invalid",
    });
    expect(deleteRecord).not.toHaveBeenCalled();

    const { repo: actDelRepo, deleteRecord: actDel } = mockWorkRepo(
      "org.hypercerts.claim.activity",
      "act1",
      null,
    );
    await deleteActivityRecord(actDelRepo, "act1");
    expect(actDel).toHaveBeenCalledWith("org.hypercerts.claim.activity", "act1");
  });
});
