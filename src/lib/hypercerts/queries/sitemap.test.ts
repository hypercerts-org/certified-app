import { afterEach, expect, it, vi } from "vitest";
import { getSitemapRecords } from "./sitemap";

const cacheLife = vi.fn();
vi.mock("next/cache", () => ({
  cacheLife: (profile: string) => cacheLife(profile),
  cacheTag: vi.fn(),
}));
const getSitemapHandle = vi.fn(async (_did: string) => null);
vi.mock("@/lib/identity", () => ({
  getSitemapHandle: (did: string) => getSitemapHandle(did),
}));

afterEach(() => {
  vi.unstubAllGlobals();
  cacheLife.mockReset();
  getSitemapHandle.mockClear();
});

const tester = "did:plc:mybak52h5b2aobvn6vvgvzep"; // in lib/test-accounts
const view = (kind: string) => (did: string) => ({
  did,
  uri: `at://${did}/${kind}/rkey`,
  indexedAt: "2026-12-01T00:00:00Z",
  record: {},
});

/** The API and Bluesky as the sitemap reads them; profiles come in two pages. */
function stubNetwork(api: Record<string, unknown> = {}) {
  const requests: URL[] = [];
  vi.stubGlobal("fetch", async (input: URL | string) => {
    const url = new URL(input);
    requests.push(url);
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
    expect(url.searchParams.get("sortDirection")).toBe("asc");
    const name = path.split(".").at(-1) ?? "";
    if (name in api) return Response.json(api[name]);
    if (name === "listProfiles")
      return url.searchParams.get("cursor")
        ? Response.json({ profiles: [view("p")("did:plc:unknown")] })
        : Response.json({ profiles: ["did:plc:person", tester].map(view("p")), cursor: "2" });
    if (name === "listOrganizations")
      return Response.json({
        actors: [
          { did: "did:plc:org", organization: { indexedAt: "2026-12-02T00:00:00Z", record: {} } },
          {
            did: "did:plc:hidden",
            organization: { indexedAt: null, record: { visibility: "unlisted" } },
          },
        ],
      });
    if (name === "listCollections")
      return Response.json({
        collections: ["did:plc:org", "did:plc:hidden", tester].map(
          view("org.hypercerts.collection"),
        ),
      });
    if (name === "listActivities")
      return Response.json({
        activities: ["did:plc:author", "did:plc:person", tester].map(
          view("org.hypercerts.claim.activity"),
        ),
      });
    if (name === "listBadgeDefinitions") return Response.json({ badgeDefinitions: [] });
    throw new Error(`Unexpected request: ${url}`);
  });
  return requests;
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
  expect(records[0].lastModified).toBe("2026-12-02T00:00:00Z");
  expect(getSitemapHandle.mock.calls.map(([did]) => did)).toEqual(["did:plc:unknown"]);
  expect(cacheLife).toHaveBeenLastCalledWith("hours");
});

it("keeps what it read when a list fails, and is made again within minutes", async () => {
  stubNetwork({ listActivities: { error: "InternalServerError" } });
  vi.spyOn(console, "error").mockImplementation(() => {});
  const paths = (await getSitemapRecords()).map((entry) => entry.path);
  expect(paths).toContain("/person.example");
  expect(paths).not.toContain("/did:plc:author/activity/rkey");
  expect(cacheLife).toHaveBeenLastCalledWith("minutes");
});

it("throws when the API answers no list, so the last sitemap is kept", async () => {
  vi.stubGlobal("fetch", async () => new Response("down", { status: 503 }));
  vi.spyOn(console, "error").mockImplementation(() => {});
  await expect(getSitemapRecords()).rejects.toThrow();
});
