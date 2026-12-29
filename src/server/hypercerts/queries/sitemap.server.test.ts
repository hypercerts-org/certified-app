import { FIXED_NOW_MS, useFixedClock } from "@test/clock";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Did } from "@/lib/records/identifiers";
import { TEST_ACCOUNTS } from "@/server/hypercerts/test-accounts";
import { getSitemapRecords } from "./sitemap";
import {
  buildActivityView,
  buildActorView,
  buildCollectionView,
  buildProfileView,
} from "./test-views";

const mocks = vi.hoisted(() => ({
  cacheLife: vi.fn(),
  getSitemapHandle: vi.fn(async (_did: string): Promise<string | null | undefined> => null),
}));

vi.mock("next/cache", () => ({ cacheLife: (profile: unknown) => mocks.cacheLife(profile) }));
vi.mock("@/server/external/identity", () => ({
  getSitemapHandle: (did: Did) => mocks.getSitemapHandle(did),
}));

const DAY_MS = 24 * 60 * 60 * 1000;
const CREATED_AT = new Date(FIXED_NOW_MS - 10 * DAY_MS).toISOString();
const INDEXED_AT = new Date(FIXED_NOW_MS - 2 * DAY_MS).toISOString();
const FUTURE_AT = new Date(FIXED_NOW_MS + 365 * DAY_MS).toISOString();
const CREATED_DAY = CREATED_AT.slice(0, 10);
const INDEXED_DAY = INDEXED_AT.slice(0, 10);

const TEST_ACCOUNT = [...TEST_ACCOUNTS][0];

const profile = (did: Did) => ({
  ...buildProfileView(did, { createdAt: CREATED_AT }),
  indexedAt: INDEXED_AT,
});

const revalidate = () =>
  (mocks.cacheLife.mock.lastCall?.[0] as { revalidate: number } | undefined)?.revalidate;

function stubNetwork(api: Record<string, unknown> = {}) {
  vi.stubGlobal("fetch", async (input: URL | string) => {
    const url = new URL(input);
    const path = url.pathname;
    if (path.endsWith("app.bsky.actor.getProfiles")) {
      return Response.json({
        profiles: url.searchParams
          .getAll("actors")
          .filter((did) => did !== "did:plc:unknown")
          .map((did) => ({
            did,
            handle: did === "did:plc:person" ? "person.example" : "handle.invalid",
          })),
      });
    }
    const name = path.split(".").at(-1) ?? "";
    if (name === "listOrganizations" && url.searchParams.get("visibility") === "unlisted") {
      return Response.json({ actors: [buildActorView("did:plc:hidden", { organization: {} })] });
    }
    expect(url.searchParams.get("sortDirection")).toBe("asc");
    if (name === "listOrganizations" || name === "listProfiles") {
      expect(url.searchParams.get("excludeUnlisted")).toBe("true");
    }
    if (name === "listProfiles") {
      expect(url.searchParams.get("hasOrganizationRecord")).toBe("false");
    }
    if (name in api) return Response.json(api[name]);
    if (name === "listProfiles") {
      return url.searchParams.get("cursor")
        ? Response.json({ profiles: [profile("did:plc:unknown")] })
        : Response.json({
            profiles: [profile("did:plc:person"), profile(TEST_ACCOUNT)],
            cursor: "2",
          });
    }
    if (name === "listOrganizations") {
      const org = buildActorView("did:plc:org", { organization: { createdAt: FUTURE_AT } });
      return Response.json({
        actors: [
          {
            ...org,
            organization: org.organization ? { ...org.organization, indexedAt: INDEXED_AT } : null,
          },
        ],
      });
    }
    if (name === "listCollections") {
      return Response.json({
        collections: ["did:plc:org", "did:plc:hidden", TEST_ACCOUNT].map((did) =>
          buildCollectionView(`at://${did}/org.hypercerts.collection/rkey`, {
            createdAt: CREATED_AT,
          }),
        ),
      });
    }
    if (name === "listActivities") {
      return Response.json({
        activities: ["did:plc:author", "did:plc:person", TEST_ACCOUNT].map((did) =>
          buildActivityView(`at://${did}/org.hypercerts.claim.activity/rkey`, {
            createdAt: CREATED_AT,
          }),
        ),
      });
    }
    if (name === "listBadgeDefinitions") return Response.json({ badgeDefinitions: [] });
    throw new Error(`Unexpected request: ${url}`);
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  useFixedClock();
  mocks.getSitemapHandle.mockResolvedValue(null);
});

describe("getSitemapRecords", () => {
  it("lists indexable accounts and records at handles, excludes test accounts and unlisted orgs, and clamps future dates", async () => {
    stubNetwork();
    const records = await getSitemapRecords();
    expect(records.map((entry) => entry.path)).toEqual([
      "/did:plc:org",
      "/person.example",
      "/did:plc:unknown",
      "/did:plc:author",
      "/did:plc:org/project/rkey",
      "/did:plc:author/activity/rkey",
      "/person.example/activity/rkey",
    ]);
    // Future createdAt falls back to indexedAt; past createdAt stays ahead of rebuild indexedAt.
    expect(records[0].lastModified).toBe(INDEXED_DAY);
    expect(records[1].lastModified).toBe(CREATED_DAY);
    expect(mocks.getSitemapHandle.mock.calls.map(([did]) => did)).toEqual(["did:plc:unknown"]);
    expect(revalidate()).toBe(3600);
  });

  it("falls back to DID and retries the handle group in minutes without short-caching the whole sitemap", async () => {
    stubNetwork();
    mocks.getSitemapHandle.mockResolvedValueOnce(undefined);

    const paths = (await getSitemapRecords()).map((entry) => entry.path);
    expect(paths).toContain("/did:plc:unknown");
    expect(mocks.cacheLife).toHaveBeenCalledWith("minutes");
    expect(revalidate()).toBe(3600);
  });

  it("throws outside build when any list fails so the previous complete sitemap remains served", async () => {
    stubNetwork({ listActivities: { error: "InternalServerError" } });
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});

    await expect(getSitemapRecords()).rejects.toThrow();
    expect(logged).toHaveBeenCalledWith(
      "[sitemap] incomplete",
      expect.objectContaining({ lists: ["activities"] }),
    );
  });

  it("ships partial records with a 60-second revalidate during production build", async () => {
    vi.stubEnv("NEXT_PHASE", "phase-production-build");
    stubNetwork({ listActivities: { error: "InternalServerError" } });
    vi.spyOn(console, "error").mockImplementation(() => {});

    const paths = (await getSitemapRecords()).map((entry) => entry.path);
    expect(paths).toContain("/person.example");
    expect(paths).not.toContain("/did:plc:author/activity/rkey");
    expect(revalidate()).toBe(60);
  });

  it("throws when the API answers none of the sitemap lists", async () => {
    vi.stubGlobal("fetch", async () => new Response("down", { status: 503 }));
    vi.spyOn(console, "error").mockImplementation(() => {});

    await expect(getSitemapRecords()).rejects.toThrow();
  });
});
