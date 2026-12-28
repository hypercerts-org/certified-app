import { afterEach, expect, it, vi } from "vitest";
import { getSitemapRecords } from "./sitemap";
import { activityView, actorView, collectionView, profileView } from "./test-views";

const cacheLife = vi.fn();
vi.mock("next/cache", () => ({ cacheLife: (profile: unknown) => cacheLife(profile) }));
const getSitemapHandle = vi.fn(async (_did: string): Promise<string | null | undefined> => null);
vi.mock("@/server/external/identity", () => ({
  getSitemapHandle: (did: string) => getSitemapHandle(did),
}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  cacheLife.mockReset();
  getSitemapHandle.mockClear();
});

const tester = "did:plc:mybak52h5b2aobvn6vvgvzep"; // in server/hypercerts/test-accounts
const profile = (did: string) => ({
  ...profileView(did, { createdAt: "2026-12-01T10:00:00Z" }),
  indexedAt: "2026-12-15T00:00:00Z", // the index was rebuilt
});

/** The sitemap's last cacheLife: how soon it is made again. */
const revalidate = () =>
  (cacheLife.mock.lastCall?.[0] as { revalidate: number } | undefined)?.revalidate;

/** The API and Bluesky as the sitemap reads them; profiles come in two pages. */
function stubNetwork(api: Record<string, unknown> = {}) {
  vi.stubGlobal("fetch", async (input: URL | string) => {
    const url = new URL(input);
    const path = url.pathname;
    if (path.endsWith("app.bsky.actor.getProfiles"))
      return Response.json({
        profiles: url.searchParams
          .getAll("actors")
          .filter((did) => did !== "did:plc:unknown")
          .map((did) => ({
            did,
            handle: did === "did:plc:person" ? "person.example" : "handle.invalid",
          })),
      });
    const name = path.split(".").at(-1) ?? "";
    if (name === "listOrganizations" && url.searchParams.get("visibility") === "unlisted")
      return Response.json({ actors: [actorView("did:plc:hidden", { organization: {} })] });
    expect(url.searchParams.get("sortDirection")).toBe("asc");
    if (name === "listOrganizations" || name === "listProfiles")
      expect(url.searchParams.get("excludeUnlisted")).toBe("true");
    if (name === "listProfiles")
      expect(url.searchParams.get("hasOrganizationRecord")).toBe("false");
    if (name in api) return Response.json(api[name]);
    if (name === "listProfiles")
      return url.searchParams.get("cursor")
        ? Response.json({ profiles: [profile("did:plc:unknown")] })
        : Response.json({ profiles: ["did:plc:person", tester].map(profile), cursor: "2" });
    if (name === "listOrganizations")
      return Response.json({
        actors: [actorView("did:plc:org", { organization: { createdAt: "2999-01-01T00:00:00Z" } })],
      });
    if (name === "listCollections")
      return Response.json({
        collections: ["did:plc:org", "did:plc:hidden", tester].map((did) =>
          collectionView(`at://${did}/org.hypercerts.collection/rkey`),
        ),
      });
    if (name === "listActivities")
      return Response.json({
        activities: ["did:plc:author", "did:plc:person", tester].map((did) =>
          activityView(`at://${did}/org.hypercerts.claim.activity/rkey`),
        ),
      });
    if (name === "listBadgeDefinitions") return Response.json({ badgeDefinitions: [] });
    throw new Error(`Unexpected request: ${url}`);
  });
}

it("lists every indexable account and every record at the handle, test accounts and unlisted organizations left out", async () => {
  stubNetwork();
  const records = await getSitemapRecords();
  expect(records.map((entry) => entry.path)).toEqual([
    "/did:plc:org", // Bluesky knows it without a valid handle
    "/person.example",
    "/did:plc:unknown", // Bluesky doesn't know it; looked up on its own
    "/did:plc:author", // no profile, but published a record
    "/did:plc:org/project/rkey",
    "/did:plc:author/activity/rkey",
    "/person.example/activity/rkey",
  ]);
  // The record's own date, or when it was indexed if that is in the future.
  expect(records[0].lastModified).toBe("2026-12-01");
  expect(records[1].lastModified).toBe("2026-12-01");
  expect(getSitemapHandle.mock.calls.map(([did]) => did)).toEqual(["did:plc:unknown"]);
  expect(revalidate()).toBe(3600);
});

it("keeps each group's handles a day or two, spread so groups filled together don't run out together", async () => {
  stubNetwork();
  await getSitemapRecords();
  const day = 24 * 60 * 60;
  const groups = cacheLife.mock.calls
    .map(([life]) => (life as { revalidate?: number }).revalidate)
    .filter((seconds): seconds is number => seconds !== undefined && seconds >= day);
  expect(groups.length).toBeGreaterThan(1);
  for (const seconds of groups) expect(seconds).toBeLessThan(2 * day);
  expect(new Set(groups).size).toBeGreaterThan(1);
});

it("lists an account whose lookup couldn't tell at its DID, without holding the sitemap at a minute", async () => {
  stubNetwork();
  getSitemapHandle.mockResolvedValueOnce(undefined);
  const paths = (await getSitemapRecords()).map((entry) => entry.path);
  expect(paths).toContain("/did:plc:unknown");
  expect(cacheLife).toHaveBeenCalledWith("minutes"); // that group, asked again next time
  expect(revalidate()).toBe(3600);
});

it("throws when it couldn't read everything, so the last sitemap, maybe complete, stays served", async () => {
  stubNetwork({ listActivities: { error: "InternalServerError" } });
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  await expect(getSitemapRecords()).rejects.toThrow();
  expect(logged).toHaveBeenCalledWith(
    "[sitemap] incomplete",
    expect.objectContaining({ lists: ["activities"] }),
  );
});

it("in the build, which has no sitemap to keep, ships what it read, made again within a minute", async () => {
  vi.stubEnv("NEXT_PHASE", "phase-production-build");
  stubNetwork({ listActivities: { error: "InternalServerError" } });
  vi.spyOn(console, "error").mockImplementation(() => {});
  const paths = (await getSitemapRecords()).map((entry) => entry.path);
  expect(paths).toContain("/person.example");
  expect(paths).not.toContain("/did:plc:author/activity/rkey");
  expect(revalidate()).toBe(60);
});

it("throws when the API answers no list, so the last sitemap is kept", async () => {
  vi.stubGlobal("fetch", async () => new Response("down", { status: 503 }));
  vi.spyOn(console, "error").mockImplementation(() => {});
  await expect(getSitemapRecords()).rejects.toThrow();
});
