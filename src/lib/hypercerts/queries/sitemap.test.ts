import { afterEach, expect, it, vi } from "vitest";
import { getSitemapRecords } from "./sitemap";

vi.mock("next/cache", () => ({ cacheLife: vi.fn(), cacheTag: vi.fn() }));
vi.mock("@/lib/identity", () => ({
  getSitemapHandle: async (did: string) => (did === "did:plc:real" ? "real.example" : null),
}));

afterEach(() => vi.unstubAllGlobals());

it("lists profiles at their handles and leaves test accounts out with all they published", async () => {
  const tester = "did:plc:mybak52h5b2aobvn6vvgvzep"; // in lib/test-accounts
  const dids = [tester, "did:plc:real", "did:plc:nohandle"];
  const record = (kind: string) => (did: string) => ({
    did,
    uri: `at://${did}/${kind}/rkey`,
    record: {},
  });
  vi.stubGlobal("fetch", async (url: URL) => {
    const path = url.pathname;
    if (path.endsWith(".listProfiles")) return Response.json({ profiles: dids.map(record("p")) });
    if (path.endsWith(".listOrganizations")) return Response.json({ actors: [] });
    if (path.endsWith(".listCollections"))
      return Response.json({ collections: dids.map(record("org.hypercerts.collection")) });
    if (path.endsWith(".listActivities"))
      return Response.json({ activities: dids.map(record("org.hypercerts.claim.activity")) });
    if (path.endsWith(".listBadgeDefinitions"))
      return Response.json({
        badgeDefinitions: dids.map(record("app.certified.badge.definition")),
      });
    throw new Error(`Unexpected request: ${url}`);
  });

  const paths = (await getSitemapRecords()).map((entry) => entry.path);
  expect(paths).toEqual([
    "/real.example",
    "/did:plc:nohandle",
    "/did:plc:real/project/rkey",
    "/did:plc:nohandle/project/rkey",
    "/did:plc:real/activity/rkey",
    "/did:plc:nohandle/activity/rkey",
    "/did:plc:real/badge/rkey",
    "/did:plc:nohandle/badge/rkey",
  ]);
});
