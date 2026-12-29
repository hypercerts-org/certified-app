import { beforeEach, describe, expect, it, vi } from "vitest";
import { queryKeys } from "@/lib/query-keys";
import type { AtUri, Did } from "@/lib/records/identifiers";
import { tags } from "@/server/hypercerts/cache";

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

import { getCombinedWorkspaceHistory, getWorkspaceHistory } from "./workspace-history";

const VIEWER = "did:plc:viewer111111111111111111" as const;
const AUTHOR = "did:plc:author222222222222222222" as const;
const SUBJECT = "did:plc:subject33333333333333333" as const;

const IMG_CID = "bafkreihdwdcefgh4dqkjv67uzcmw7ojee6xedzdetojuzjevtenxquvyku";

const CERT_URI = `at://${AUTHOR}/org.hypercerts.claim.activity/act1` as const;
const UPDATE_URI = `at://${AUTHOR}/org.hypercerts.context.attachment/upd1` as const;
const ENDORSEMENT_URI = `at://${AUTHOR}/app.certified.badge.award/aw1` as const;

const SORT_AT = "2026-12-01T10:00:00Z";

const accountRef = (did: Did) => ({ $type: "org.hypercerts.view.defs#accountRef", did });

const recordRef = (uri: AtUri, cid?: string) => ({
  $type: "org.hypercerts.view.defs#recordRef",
  uri,
  ...(cid ? { cid } : {}),
});

const itemView = (fields: Record<string, unknown>) => ({
  $type: "org.hypercerts.view.defs#itemView",
  ...fields,
});

beforeEach(() => {
  vi.clearAllMocks();
});

describe("workspace history through Views", () => {
  it("requires the workspace feed to be deployed, with no silent fallback to the API", async () => {
    const fetchMock = vi.fn(async () =>
      Response.json({ error: "UnsupportedFeed" }, { status: 400 }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(getWorkspaceHistory(AUTHOR)).rejects.toMatchObject({ code: "UnsupportedFeed" });
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("expires first pages on writes by any member and leaves cursors or over-budget scopes uncached", async () => {
    vi.stubGlobal("fetch", async () => Response.json({ feed: [], cursor: "more" }));

    const { cursor } = await getCombinedWorkspaceHistory(VIEWER, [AUTHOR]);
    expect(mocks.cacheLife).toHaveBeenCalledExactlyOnceWith({
      stale: 0,
      revalidate: 15,
      expire: 60,
    });
    for (const did of [VIEWER, AUTHOR]) {
      expect(mocks.cacheTag.mock.calls.flat()).toEqual(
        expect.arrayContaining([tags.feed(did), tags.actorLikes(did), tags.actorReposts(did)]),
      );
    }

    mocks.cacheLife.mockClear();
    await getCombinedWorkspaceHistory(VIEWER, [AUTHOR], cursor ?? undefined);
    // 22 groups + viewer = 23 actors × 6 tags = 138 > 128 cache-tag budget.
    await getCombinedWorkspaceHistory(
      VIEWER,
      Array.from({ length: 22 }, (_, i): Did => `did:web:g${i}.test`),
    );
    expect(mocks.cacheLife).not.toHaveBeenCalled();
  });

  it("uses the badge definition owner's icon when an authorized issuer awards it", async () => {
    const badge = `at://${VIEWER}/app.certified.badge.definition/one` as const;
    vi.stubGlobal("fetch", async () =>
      Response.json({
        feed: [
          itemView({
            kind: "badge",
            uri: ENDORSEMENT_URI,
            actor: accountRef(AUTHOR),
            subject: accountRef(SUBJECT),
            context: recordRef(badge),
            sortAt: SORT_AT,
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

  it("requests one ordered page for the authorized accounts, renders nested action context, and rejects cross-scope cursors", async () => {
    const calls: unknown[] = [];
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
            sortAt: SORT_AT,
          }),
          itemView({
            uri: UPDATE_URI,
            actor: accountRef(AUTHOR),
            kind: "update",
            subject: recordRef(CERT_URI),
            sortAt: SORT_AT,
          }),
          itemView({ uri: CERT_URI, actor: accountRef(AUTHOR), kind: "activity", sortAt: SORT_AT }),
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
    const fetchMock = vi.fn(async () =>
      Response.json({
        feed: [
          itemView({
            uri: UPDATE_URI,
            actor: accountRef(AUTHOR),
            kind: "update",
            sortAt: SORT_AT,
          }),
        ],
        records: [],
        actors: [],
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    expect(await getCombinedWorkspaceHistory(VIEWER, [], undefined, "groups")).toMatchObject({
      items: [],
      cursor: null,
    });
    expect(fetchMock).not.toHaveBeenCalled();

    await expect(
      getCombinedWorkspaceHistory(VIEWER, [SUBJECT], undefined, "groups"),
    ).rejects.toThrow("Invalid workspace action");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("isolates the groups tab after a membership change even when no page has a cursor", async () => {
    vi.stubGlobal("fetch", async () => Response.json({ feed: [] }));
    const key = async (groups: Did[]) => {
      const { scopeKey } = await getCombinedWorkspaceHistory(VIEWER, groups);
      return queryKeys.workspaceHistory(VIEWER, "groups", scopeKey);
    };
    const first = await key([AUTHOR, SUBJECT]);
    expect(await key([SUBJECT, AUTHOR])).toEqual(first);
    expect(await key([SUBJECT])).not.toEqual(first);
  });

  it("sends every membership in one call, even at the CGS limit", async () => {
    const groups = Array.from({ length: 1000 }, (_, i): Did => `did:web:org${i}.test`);
    const fetchMock = vi.fn(async (_: unknown, init: RequestInit) => {
      expect(JSON.parse(String(init.body))).toMatchObject({
        params: { actors: [VIEWER, ...groups.sort()] },
      });
      return Response.json({ feed: [] });
    });
    vi.stubGlobal("fetch", fetchMock);

    await getCombinedWorkspaceHistory(VIEWER, groups);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
