import { type LexMap, parseCid } from "@atproto/lex";
import type { OAuthSession } from "@atproto/oauth-client-node";
import { buildMalformed } from "@test/malformed";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AtUri, Did } from "@/lib/records/identifiers";

const mocks = vi.hoisted(() => ({
  getPdsUrl: vi.fn(),
  fetchPublicUrl: vi.fn(),
  logError: vi.fn(),
}));

vi.mock("@/server/external/identity", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/external/identity")>()),
  getPdsUrl: (...args: unknown[]) => mocks.getPdsUrl(...args),
  fetchPublicUrl: (...args: unknown[]) => mocks.fetchPublicUrl(...args),
}));
vi.mock("@/server/telemetry/log", () => ({
  logError: (...args: unknown[]) => mocks.logError(...args),
}));

import {
  findEndorsementDefinition,
  getReadRepository,
  type ReadRepository,
  readAwardedBadgeUri,
  readOrganizationDetails,
  readProfileDetails,
  readPublicRecord,
  readUpdateDraft,
} from "./repo-reads";

const USER = "did:plc:ewvi7nxzyoun6zhxrhs64oiz" as const;
const ORG = "did:plc:aaaaaaaaaaaaaaaaaaaaaaaa" as const;
const VALID_CID = "bafkreie4co62vc6zxwzeiwrlzpupc6f3iaprdvz3q3zcszb6rugrpvgxzu";

function repoFrom(
  records: Record<string, { cid: string; value: LexMap }>,
  pages: { records: { uri: AtUri; cid: string; value: LexMap }[]; cursor?: string }[] = [],
  did: Did = USER,
): ReadRepository {
  let page = 0;
  return {
    did,
    getRecord: async (collection, rkey) => records[`${collection}/${rkey}`] ?? null,
    listRecords: async () => pages[page++] ?? { records: [] },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getPdsUrl.mockRejectedValue(new Error("PDS down"));
});

describe("readAwardedBadgeUri", () => {
  const BADGE = `at://${ORG}/app.certified.badge.definition/b1` as const;

  it("reads the badge an award points to", async () => {
    const repo = repoFrom({
      "app.certified.badge.award/a1": { cid: "bafya1", value: { badge: { uri: BADGE } } },
    });
    expect(await readAwardedBadgeUri(repo, "a1")).toBe(BADGE);
  });

  it("returns null when the award does not exist", async () => {
    expect(await readAwardedBadgeUri(repoFrom({}), "a1")).toBeNull();
  });

  it("logs a failed read and returns null so deletion can proceed", async () => {
    const repo: ReadRepository = {
      ...repoFrom({}),
      getRecord: async () => {
        throw new Error("PDS down");
      },
    };
    expect(await readAwardedBadgeUri(repo, "a1")).toBeNull();
    expect(mocks.logError).toHaveBeenCalledTimes(1);
  });
});

describe("findEndorsementDefinition", () => {
  const defRecord = (rkey: string, overrides: Record<string, unknown> = {}, did: Did = USER) => ({
    uri: `at://${did}/app.certified.badge.definition/${rkey}` as const,
    cid: `bafy${rkey}`,
    value: {
      $type: "app.certified.badge.definition",
      badgeType: "endorsement",
      title: "Endorsement",
      createdAt: "2026-06-01T00:00:00.000Z",
      ...overrides,
    },
  });

  it("returns null when no valid Endorsement definition allows the repo to issue it", async () => {
    const repo = repoFrom({}, [
      {
        records: [
          defRecord("custom", { title: "Trusted Evaluator" }),
          defRecord("lowercase", { title: "endorsement" }),
          defRecord("other-type", { badgeType: "recognition", title: "Endorsement" }),
          defRecord("disallowed", { allowedIssuers: [{ did: ORG }] }),
          defRecord("empty-issuers", { allowedIssuers: [] }),
          defRecord("invalid", { createdAt: "not-a-datetime" }),
        ],
      },
    ]);
    expect(await findEndorsementDefinition(repo)).toBeNull();
  });

  it("ignores spoofed definitions whose URI names another DID or collection", async () => {
    const repo = repoFrom({}, [
      {
        records: [
          defRecord("spoof-did", { createdAt: "2020-01-01T00:00:00.000Z" }, ORG),
          {
            ...defRecord("spoof-col", { createdAt: "2020-01-01T00:00:00.000Z" }),
            uri: `at://${USER}/org.hypercerts.collection/spoof-col`,
          },
          defRecord("real", { createdAt: "2026-03-01T00:00:00.000Z" }),
        ],
      },
    ]);
    expect(await findEndorsementDefinition(repo)).toBe(
      `at://${USER}/app.certified.badge.definition/real`,
    );
  });

  it("matches across pages and picks the oldest valid Endorsement definition", async () => {
    const repo = repoFrom({}, [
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
            allowedIssuers: [{ did: USER }],
          }),
        ],
      },
    ]);
    expect(await findEndorsementDefinition(repo)).toBe(
      `at://${USER}/app.certified.badge.definition/older`,
    );
  });
});

describe("getReadRepository", () => {
  it("strips foreign-DID URIs from listRecords and rejects mismatched URIs from getRecord", async () => {
    const session = {
      did: USER,
      fetchHandler: async (path: string) => {
        if (path.includes("listRecords")) {
          return Response.json({
            records: [
              {
                uri: `at://${ORG}/app.certified.badge.definition/foreign`,
                cid: VALID_CID,
                value: { $type: "app.certified.badge.definition" },
              },
              {
                uri: `at://${USER}/app.certified.badge.definition/own1`,
                cid: VALID_CID,
                value: { $type: "app.certified.badge.definition" },
              },
            ],
          });
        }
        return Response.json({
          uri: `at://${ORG}/app.certified.actor.profile/self`,
          cid: VALID_CID,
          value: { $type: "app.certified.actor.profile", displayName: "Spoof" },
        });
      },
    } as unknown as OAuthSession;

    const repo = await getReadRepository(session, USER);
    const listed = await repo.listRecords("app.certified.badge.definition");
    expect(listed.records.map((r) => r.uri)).toEqual([
      `at://${USER}/app.certified.badge.definition/own1`,
    ]);
    await expect(repo.getRecord("app.certified.actor.profile", "self")).rejects.toThrow(
      /different URI/,
    );
  });

  it("returns null when the PDS responds with RecordNotFound", async () => {
    const session = {
      did: USER,
      fetchHandler: async () =>
        Response.json({ error: "RecordNotFound", message: "missing" }, { status: 400 }),
    } as unknown as OAuthSession;

    const repo = await getReadRepository(session, USER);
    expect(await repo.getRecord("app.certified.actor.profile", "self")).toBeNull();
  });
});

describe("readPublicRecord", () => {
  it("rejects malformed AT-URIs and non-DID authorities without querying any PDS", async () => {
    expect(await readPublicRecord(buildMalformed("not-an-at-uri"))).toBeNull();
    expect(await readPublicRecord("at://not-a-did/app.certified.actor.profile/self")).toBeNull();
    expect(mocks.getPdsUrl).not.toHaveBeenCalled();
  });

  it("reads a public record from the authority's PDS via fetchPublicUrl", async () => {
    const uri = `at://${ORG}/org.hypercerts.collection/list1` as const;
    mocks.getPdsUrl.mockResolvedValue("https://pds.example");
    mocks.fetchPublicUrl.mockResolvedValue(
      Response.json({
        uri,
        cid: VALID_CID,
        value: { $type: "org.hypercerts.collection", title: "Saved list" },
      }),
    );

    expect(await readPublicRecord(uri)).toEqual({
      uri,
      cid: VALID_CID,
      value: { $type: "org.hypercerts.collection", title: "Saved list" },
    });
    expect(mocks.getPdsUrl).toHaveBeenCalledWith(ORG);
    expect(mocks.fetchPublicUrl).toHaveBeenCalledTimes(1);
  });

  // The graph keeps "no list" for hours, so an outage must not silently read as absent for strict callers.
  it("throws on PDS failure for strict callers and returns null while logging otherwise", async () => {
    const uri = `at://${ORG}/org.hypercerts.collection/list` as const;
    await expect(readPublicRecord(uri, { strict: true })).rejects.toThrow("PDS down");
    expect(mocks.logError).not.toHaveBeenCalled();

    expect(await readPublicRecord(uri)).toBeNull();
    expect(mocks.logError).toHaveBeenCalledTimes(1);
  });
});

describe("profile, organization, and attachment edit readers", () => {
  it("projects profile and organization details with defaults when absent and parsed fields when present", async () => {
    const empty = repoFrom({});
    expect(await readProfileDetails(empty)).toMatchObject({
      cid: null,
      displayName: "",
      avatarUrl: null,
    });
    expect(await readOrganizationDetails(empty)).toMatchObject({
      exists: false,
      cid: null,
      visibility: "public",
    });

    const populated = repoFrom({
      "app.certified.actor.profile/self": {
        cid: "bafyprof",
        value: {
          $type: "app.certified.actor.profile",
          displayName: "Ada",
        },
      },
      "app.certified.actor.organization/self": {
        cid: "bafyorg",
        value: {
          $type: "app.certified.actor.organization",
          legalName: "Valley Trust",
          foundedDate: "2020-05-01T00:00:00.000Z",
          longDescription: { $type: "pub.leaflet.pages.linearDocument", blocks: [] },
          visibility: "unlisted",
        },
      },
    });
    expect(await readProfileDetails(populated)).toMatchObject({
      cid: "bafyprof",
      displayName: "Ada",
    });
    expect(await readOrganizationDetails(populated)).toMatchObject({
      exists: true,
      cid: "bafyorg",
      legalName: "Valley Trust",
      foundedDate: "2020-05-01",
      longDescriptionReadOnly: true,
      visibility: "unlisted",
    });
  });

  it("projects attachment images, links, and Leaflet descriptions for editing while flagging external refs read-only", async () => {
    const cid = "bafkreihdwdcefgh4dqkjv67uzcmw7ojee6xedzdetojuzjevtenxquvyku";
    const repo = repoFrom({
      "org.hypercerts.context.attachment/upd1": {
        cid: "bafyupd",
        value: {
          $type: "org.hypercerts.context.attachment",
          title: "Field report",
          shortDescription: "Summary",
          description: { $type: "pub.leaflet.pages.linearDocument", blocks: [] },
          subjects: [{ uri: `at://${USER}/org.hypercerts.collection/proj1` }],
          content: [
            {
              $type: "org.hypercerts.defs#smallBlob",
              blob: { $type: "blob", ref: parseCid(cid), mimeType: "image/jpeg", size: 123 },
            },
            { $type: "org.hypercerts.defs#uri", uri: "https://example.org/report" },
          ],
        },
      },
      "org.hypercerts.context.attachment/upd2": {
        cid: "bafyupd2",
        value: {
          $type: "org.hypercerts.context.attachment",
          title: "External report",
          description: { $type: "org.hypercerts.defs#uri", uri: "https://example.org/doc" },
        },
      },
    });

    const editable = await readUpdateDraft(repo, "upd1");
    expect(editable).toMatchObject({
      cid: "bafyupd",
      title: "Field report",
      shortDescription: "Summary",
      description: { $type: "pub.leaflet.pages.linearDocument", blocks: [] },
      descriptionReadOnly: false,
      links: ["https://example.org/report"],
      subjectUri: `at://${USER}/org.hypercerts.collection/proj1`,
    });
    expect(editable?.images).toHaveLength(1);
    expect(editable?.images[0]?.cid).toBe(cid);

    const external = await readUpdateDraft(repo, "upd2");
    expect(external).toMatchObject({
      cid: "bafyupd2",
      description: "",
      descriptionReadOnly: true,
    });
  });
});
