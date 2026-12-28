import type { LexMap } from "@atproto/lex";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getHandle: vi.fn(),
  getPlace: vi.fn(),
}));

vi.mock("@/server/external/identity", () => ({
  getHandle: (...args: unknown[]) => mocks.getHandle(...args),
}));
vi.mock("@/server/hypercerts/queries", () => ({
  getPlace: (...args: unknown[]) => mocks.getPlace(...args),
}));

import { activityForEditing, keptContributors, projectForEditing } from "./record-drafts";
import type { ReadRepository } from "./repo-reads";

const DID = "did:plc:abc123";

const repoWith = (value: Record<string, unknown> | null): ReadRepository => ({
  did: DID,
  getRecord: async () => (value ? { cid: "bafycurrent", value: value as LexMap } : null),
  listRecords: async () => ({ records: [] }),
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getHandle.mockResolvedValue("alice.example.com");
  mocks.getPlace.mockResolvedValue({
    name: "Kitale, Kenya",
    short: "Kenya",
    point: { lat: 1, lng: 35 },
  });
});

describe("activityForEditing", () => {
  it("returns null when the activity record does not exist", async () => {
    expect(await activityForEditing(repoWith(null), "missing")).toBeNull();
  });

  it("fills the edit form from the stored activity record", async () => {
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

  it("flags unsupported formats and extra locations as kept so editing stays lossless", async () => {
    const editing = await activityForEditing(
      repoWith({
        title: "T",
        shortDescription: "S",
        description: { $type: "pub.leaflet.pages.linearDocument", blocks: [] },
        workScope: { $type: "org.hypercerts.workscope.cel", expression: "x", usedTags: [] },
        contributors: [{ contributorIdentity: { uri: "at://x/y/z", cid: "bafy" } }],
        locations: [
          { uri: `at://${DID}/app.certified.location/1`, cid: "bafyloc1" },
          { uri: `at://${DID}/app.certified.location/2`, cid: "bafyloc2" },
          { uri: `at://${DID}/app.certified.location/3`, cid: "bafyloc3" },
        ],
      }),
      "3k",
    );

    expect(editing?.kept).toEqual({
      description: true,
      workScope: true,
      contributors: 1,
      locations: 2,
    });
    expect(editing?.initial.contributors).toEqual([]);
  });

  it("deduplicates and caps contributor DID handle lookups with bounded concurrency", async () => {
    let active = 0;
    let maxActive = 0;
    mocks.getHandle.mockImplementation(async (did: string) => {
      active++;
      maxActive = Math.max(maxActive, active);
      await Promise.resolve();
      active--;
      return `${did.slice(-4)}.example`;
    });

    // 130 rows: first 50 repeat the same 10 DIDs, next 80 are distinct ->
    // only distinct DIDs within the first 100 rows are resolved (10 + 50 = 60 calls).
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
    // First-100 rows get resolved handles; past-cap rows keep their raw DIDs.
    expect(editing?.initial.contributors[0]?.identity).toBe("0000.example");
    expect(editing?.initial.contributors[120]?.identity).toBe(
      `did:plc:user${String(120).padStart(20, "0")}`,
    );
  });
});

describe("projectForEditing", () => {
  it("returns null when the project record does not exist", async () => {
    expect(await projectForEditing(repoWith(null), "missing")).toBeNull();
  });

  it("fills the edit form from the stored project record", async () => {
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

  it("marks unknown external description objects as kept so editing does not overwrite them", async () => {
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
});

describe("keptContributors", () => {
  it("preserves linked and mixed contributors the form cannot edit while dropping inline and empty entries", () => {
    const kept = keptContributors({
      contributors: [
        // Inline: edited by the form, rewritten from form rows on save.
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
        // Linked as records of their own: preserved as SDK inputs.
        {
          contributorIdentity: { uri: "at://did:plc:x/org.example.person/1", cid: "bafy1" },
          contributionDetails: { uri: "at://did:plc:x/org.example.role/1", cid: "bafy2" },
          contributionWeight: "2",
        },
        // Inline identity with linked role: also preserved.
        {
          contributorIdentity: {
            $type: "org.hypercerts.claim.activity#contributorIdentity",
            identity: "Alice",
          },
          contributionDetails: { uri: "at://did:plc:x/org.example.role/2", cid: "bafy3" },
        },
        // No resolvable identity: dropped.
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
