import { type LexMap, parseCid } from "@atproto/lex";
import { describe, expect, it, vi } from "vitest";
import {
  awardedBadgeUri,
  findEndorsementDefinition,
  getAttachmentForEditing,
  getOrganizationDetails,
  getProfileDetails,
  type ReadRepository,
  readPublicRecord,
  readRepositoryFor,
} from "./repo-reads";

vi.mock("server-only", () => ({}));
vi.mock("@/server/external/identity", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/external/identity")>()),
  getPdsUrl: async () => {
    throw new Error("PDS down");
  },
}));

const USER = "did:plc:ewvi7nxzyoun6zhxrhs64oiz";
const ORG = "did:plc:aaaaaaaaaaaaaaaaaaaaaaaa";

function repoFrom(
  records: Record<string, { cid: string; value: LexMap }>,
  pages: { records: { uri: string; cid: string; value: LexMap }[]; cursor?: string }[] = [],
  did = USER,
): ReadRepository {
  let page = 0;
  return {
    did: did as ReadRepository["did"],
    getRecord: async (collection, rkey) => records[`${collection}/${rkey}`] ?? null,
    listRecords: async () => pages[page++] ?? { records: [] },
  };
}

describe("awardedBadgeUri", () => {
  const BADGE = `at://${ORG}/app.certified.badge.definition/b1`;

  it("reads the badge an award is for", async () => {
    const repo = repoFrom({
      "app.certified.badge.award/a1": { cid: "bafya1", value: { badge: { uri: BADGE } } },
    });
    expect(await awardedBadgeUri(repo, "a1")).toBe(BADGE);
  });

  it("is null when the award is gone", async () => {
    expect(await awardedBadgeUri(repoFrom({}), "a1")).toBeNull();
  });

  it("logs a failed read and is null, so the delete can go ahead", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const repo = {
      ...repoFrom({}),
      getRecord: async () => {
        throw new Error("PDS down");
      },
    };
    expect(await awardedBadgeUri(repo, "a1")).toBeNull();
    expect(logged).toHaveBeenCalled();
    logged.mockRestore();
  });
});

describe("findEndorsementDefinition", () => {
  const defRecord = (
    rkey: string,
    overrides: Record<string, unknown> = {},
    did: string = USER,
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

  it("returns null when the repository has no matching Endorsement definition", async () => {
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

  it("ignores definitions whose URI names a different DID or collection", async () => {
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

  it("matches title 'Endorsement' and badgeType 'endorsement' across pages, picking the oldest", async () => {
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

  it("filters foreign URIs from PDS listRecords and rejects mismatched URI from getRecord", async () => {
    const validCid = "bafkreie4co62vc6zxwzeiwrlzpupc6f3iaprdvz3q3zcszb6rugrpvgxzu";
    const session = {
      did: USER,
      fetchHandler: async (path: string) => {
        if (path.includes("listRecords")) {
          return Response.json({
            records: [
              {
                uri: `at://${ORG}/app.certified.badge.definition/foreign`,
                cid: validCid,
                value: { $type: "app.certified.badge.definition" },
              },
              {
                uri: `at://${USER}/app.certified.badge.definition/own1`,
                cid: validCid,
                value: { $type: "app.certified.badge.definition" },
              },
            ],
          });
        }
        return Response.json({
          uri: `at://${ORG}/app.certified.actor.profile/self`,
          cid: validCid,
          value: { $type: "app.certified.actor.profile", displayName: "Spoof" },
        });
      },
    } as unknown as import("@atproto/oauth-client-node").OAuthSession;

    const repo = await readRepositoryFor(session, USER);
    const listed = await repo.listRecords("app.certified.badge.definition");
    expect(listed.records.map((r) => r.uri)).toEqual([
      `at://${USER}/app.certified.badge.definition/own1`,
    ]);
    await expect(repo.getRecord("app.certified.actor.profile", "self")).rejects.toThrow(
      /different URI/,
    );
    expect(await readPublicRecord("not-an-at-uri")).toBeNull();
    expect(await readPublicRecord(`at://not-a-did/app.certified.actor.profile/self`)).toBeNull();
  });

  // The graph keeps "no list" for hours, so an outage must not read as one.
  it("tells a strict caller that the PDS failed, and others that there is no record", async () => {
    const uri = `at://${ORG}/org.hypercerts.collection/list`;
    await expect(readPublicRecord(uri, { strict: true })).rejects.toThrow("PDS down");
    expect(await readPublicRecord(uri)).toBeNull();
  });
});

describe("profile, organization, and attachment edit readers", () => {
  it("reads profile and organization details with defaults when records are absent or present", async () => {
    const empty = repoFrom({});
    expect(await getProfileDetails(empty)).toMatchObject({
      cid: null,
      displayName: "",
      avatarUrl: null,
    });
    expect(await getOrganizationDetails(empty)).toMatchObject({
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
          pronouns: "she/her",
          langs: ["en"],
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
    expect(await getProfileDetails(populated)).toMatchObject({
      cid: "bafyprof",
      displayName: "Ada",
      pronouns: "she/her",
      langs: ["en"],
    });
    expect(await getOrganizationDetails(populated)).toMatchObject({
      exists: true,
      cid: "bafyorg",
      legalName: "Valley Trust",
      foundedDate: "2020-05-01",
      longDescriptionReadOnly: true,
      visibility: "unlisted",
    });
  });

  it("reads attachment images, links, and Leaflet descriptions for inline editing while flagging external refs read-only", async () => {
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

    const editable = await getAttachmentForEditing(repo, "upd1");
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

    const external = await getAttachmentForEditing(repo, "upd2");
    expect(external).toMatchObject({
      cid: "bafyupd2",
      description: "",
      descriptionReadOnly: true,
    });
  });
});
