import type { LexMap } from "@atproto/lex";
import { describe, expect, it, vi } from "vitest";
import { activityForEditing, keptContributors, projectForEditing } from "./record-drafts";
import type { ReadRepository } from "./repo-reads";

const mocks = vi.hoisted(() => ({
  getHandle: vi.fn(async (_did: string) => "alice.example.com"),
}));

vi.mock("@/server/external/identity", () => ({
  getHandle: mocks.getHandle,
}));
vi.mock("@/server/hypercerts/queries", () => ({
  getPlace: async () => ({ name: "Kitale, Kenya", short: "Kenya", point: { lat: 1, lng: 35 } }),
}));

const DID = "did:plc:abc123";
const repoWith = (value: Record<string, unknown>): ReadRepository => ({
  did: DID,
  getRecord: async () => ({ cid: "bafycurrent", value: value as LexMap }),
  listRecords: async () => ({ records: [] }),
});

describe("activityForEditing", () => {
  it("fills the form from the stored record", async () => {
    const editing = await activityForEditing(
      repoWith({
        $type: "org.hypercerts.claim.activity",
        title: "Planting day",
        shortDescription: "We planted trees.",
        description: { $type: "org.hypercerts.defs#descriptionString", value: "All of it." },
        workScope: { $type: "org.hypercerts.claim.activity#workScopeString", scope: "planting" },
        startDate: "2026-03-01T00:00:00Z",
        contributors: [
          {
            contributorIdentity: {
              $type: "org.hypercerts.claim.activity#contributorIdentity",
              identity: DID,
            },
            contributionWeight: "2",
          },
        ],
        locations: [{ uri: `at://${DID}/app.certified.location/1`, cid: "bafyloc" }],
        createdAt: "2026-03-02T00:00:00Z",
      }),
      "3k",
    );
    expect(editing?.initial).toMatchObject({
      title: "Planting day",
      shortDescription: "We planted trees.",
      description: "All of it.",
      workScope: "planting",
      startDate: "2026-03-01",
      endDate: "",
      contributors: [{ identity: "alice.example.com", role: "", share: "2" }],
      location: {
        kind: "saved",
        uri: `at://${DID}/app.certified.location/1`,
        name: "Kitale, Kenya",
      },
    });
    expect(editing?.kept).toEqual({
      description: false,
      workScope: false,
      contributors: 0,
      locations: 0,
    });
  });

  it("keeps what the form can't show", async () => {
    const editing = await activityForEditing(
      repoWith({
        title: "T",
        shortDescription: "S",
        description: { $type: "pub.leaflet.pages.linearDocument", blocks: [] },
        workScope: { $type: "org.hypercerts.workscope.cel", expression: "x", usedTags: [] },
        contributors: [{ contributorIdentity: { uri: "at://x/y/z", cid: "bafy" } }],
      }),
      "3k",
    );
    expect(editing?.kept).toEqual({
      description: true,
      workScope: true,
      contributors: 1,
      locations: 0,
    });
    expect(editing?.initial.contributors).toEqual([]);
  });

  // The app loads no picture from a host a record's author chose, so the form
  // has none to show. A save must not take that as "no picture" and remove it.
  it("keeps a picture stored as a URL at another host, with nothing to show", async () => {
    const image = (uri: string) =>
      activityForEditing(
        repoWith({
          title: "T",
          shortDescription: "S",
          image: { $type: "org.hypercerts.defs#uri", uri },
        }),
        "3k",
      );
    expect((await image("https://192.0.2.1/photo.png"))?.initial.image).toEqual({ kept: "" });

    const onCdn = `https://cdn.bsky.app/img/feed_thumbnail/plain/${DID}/cid@jpeg`;
    expect((await image(onCdn))?.initial.image).toEqual({ kept: onCdn });
  });

  it("deduplicates and caps contributor DID handle lookups with bounded concurrency", async () => {
    let active = 0;
    let maxActive = 0;
    mocks.getHandle.mockClear();
    mocks.getHandle.mockImplementation(async (did: string) => {
      active++;
      maxActive = Math.max(maxActive, active);
      await Promise.resolve();
      active--;
      return `${did.slice(-4)}.example`;
    });

    // 130 rows: first 50 repeat the same 10 DIDs, next 80 are distinct ->
    // only distinct DIDs within the first 100 rows are resolved (<= 60 calls).
    const contributors = Array.from({ length: 130 }, (_, i) => {
      const idx = i < 50 ? i % 10 : i;
      return {
        contributorIdentity: {
          $type: "org.hypercerts.claim.activity#contributorIdentity",
          identity: `did:plc:user${String(idx).padStart(20, "0")}`,
        },
      };
    });

    const editing = await activityForEditing(
      repoWith({ title: "Big", shortDescription: "Many", contributors }),
      "3k",
    );
    expect(mocks.getHandle).toHaveBeenCalledTimes(60);
    expect(maxActive).toBeLessThanOrEqual(5);
    // Past-cap rows keep their raw DIDs instead of triggering unbounded lookups.
    expect(editing?.initial.contributors[120]?.identity).toBe(
      `did:plc:user${String(120).padStart(20, "0")}`,
    );
  });
});

describe("projectForEditing", () => {
  it("fills the form from the stored record", async () => {
    const activity = `at://${DID}/org.hypercerts.claim.activity/a1`;
    const editing = await projectForEditing(
      repoWith({
        type: "project",
        title: "Forest",
        shortDescription: "Trees",
        items: [{ itemIdentifier: { uri: activity, cid: "bafya" } }],
        createdAt: "2026-03-02T00:00:00Z",
      }),
      "3p",
    );
    expect(editing?.initial).toMatchObject({
      title: "Forest",
      shortDescription: "Trees",
      description: "",
      activities: [activity],
      banner: null,
      location: null,
    });
  });

  it("loads an inline Leaflet linearDocument directly into the editor instead of marking it kept", async () => {
    const editing = await projectForEditing(
      repoWith({
        type: "project",
        title: "Forest",
        description: {
          $type: "pub.leaflet.pages.linearDocument",
          blocks: [
            { block: { $type: "pub.leaflet.blocks.header", level: 1, plaintext: "Our Vision" } },
            { block: { $type: "pub.leaflet.blocks.text", plaintext: "First paragraph." } },
            { block: { $type: "pub.leaflet.blocks.text", plaintext: "Second paragraph." } },
          ],
        },
        createdAt: "2026-03-02T00:00:00Z",
      }),
      "3p",
    );
    expect(editing?.keptDescription).toBe(false);
    expect(editing?.initial.description).toMatchObject({
      $type: "pub.leaflet.pages.linearDocument",
      blocks: [
        { block: { $type: "pub.leaflet.blocks.header", level: 1, plaintext: "Our Vision" } },
        { block: { $type: "pub.leaflet.blocks.text", plaintext: "First paragraph." } },
        { block: { $type: "pub.leaflet.blocks.text", plaintext: "Second paragraph." } },
      ],
    });
  });

  it("marks unknown external description objects as kept so editing doesn't overwrite them", async () => {
    const editing = await projectForEditing(
      repoWith({
        type: "project",
        title: "Forest",
        description: {
          $type: "com.atproto.repo.strongRef",
          uri: `at://${DID}/pub.leaflet.document/doc1`,
          cid: "bafydoc",
        },
        createdAt: "2026-03-02T00:00:00Z",
      }),
      "3p",
    );
    expect(editing?.keptDescription).toBe(true);
  });

  it("keeps an avatar and a banner stored as URLs at another host", async () => {
    const editing = await projectForEditing(
      repoWith({
        type: "project",
        title: "Forest",
        avatar: { $type: "org.hypercerts.defs#uri", uri: "https://192.0.2.1/logo.png" },
        banner: { $type: "org.hypercerts.defs#uri", uri: "https://192.0.2.1/banner.png" },
        createdAt: "2026-03-02T00:00:00Z",
      }),
      "3p",
    );
    expect(editing?.initial.avatar).toEqual({ kept: "" });
    expect(editing?.initial.banner).toEqual({ kept: "" });
  });
});

describe("keptContributors", () => {
  it("keeps what the form doesn't edit, so a save doesn't drop linked contributors", () => {
    const kept = keptContributors({
      contributors: [
        // Inline: the form edits it, and the save writes it from the form's rows.
        {
          contributorIdentity: {
            $type: "org.hypercerts.claim.activity#contributorIdentity",
            identity: DID,
          },
          contributionDetails: {
            $type: "org.hypercerts.claim.activity#contributorRole",
            role: "Lead",
          },
        },
        // Linked as records of their own: kept as they are.
        {
          contributorIdentity: { uri: "at://did:plc:x/org.example.person/1", cid: "bafy1" },
          contributionDetails: { uri: "at://did:plc:x/org.example.role/1", cid: "bafy2" },
          contributionWeight: "2",
        },
        // An inline identity with a linked role: the form can't show it either.
        {
          contributorIdentity: {
            $type: "org.hypercerts.claim.activity#contributorIdentity",
            identity: "Alice",
          },
          contributionDetails: { uri: "at://did:plc:x/org.example.role/2", cid: "bafy3" },
        },
        // Nothing to refer to: dropped.
        { contributorIdentity: {} },
      ],
    } as unknown as LexMap);
    expect(kept).toEqual([
      {
        identity: { uri: "at://did:plc:x/org.example.person/1" },
        details: { uri: "at://did:plc:x/org.example.role/1" },
        weight: "2",
      },
      { identity: { inline: "Alice" }, details: { uri: "at://did:plc:x/org.example.role/2" } },
    ]);
  });
});
