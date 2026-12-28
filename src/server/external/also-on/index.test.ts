import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ cacheLife: vi.fn(), logError: vi.fn() }));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ cacheLife: mocks.cacheLife }));
vi.mock("@/server/hypercerts/queries", () => ({ getIssuerBadgesForSubject: async () => [] }));
vi.mock("@/server/telemetry/log", () => ({ logError: mocks.logError }));

const { getAlsoOn } = await import("./index");

const SITE = "https://www.gainforest.app";
const ACCOUNT = "did:plc:gainforest1111111111111a";
const PAGE = `${SITE}/en/account/${encodeURIComponent(ACCOUNT)}`;

const locs = (urls: string[]) => urls.map((url) => `<loc>${url}</loc>`).join("");
const sitemapIndex = (files: number) =>
  locs(Array.from({ length: files }, (_, i) => `${SITE}/sitemap/organizations-${i}.xml`));
const accountLocs = (dids: string[]) => locs(dids.map((did) => `${SITE}/en/account/${did}`));

/**
 * Stands in for the network, under the real safe fetch: answers the index
 * with `files` sub-sitemaps, each with `body`, and keeps the requests made.
 */
function serveGainforest(files: number, body: string) {
  const requests: Request[] = [];
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    requests.push(request);
    return new Response(request.url === `${SITE}/sitemap.xml` ? sitemapIndex(files) : body);
  });
  return requests;
}

const gainforestLink = async () =>
  (await getAlsoOn(ACCOUNT)).find((found) => found.app === "GainForest")?.href;

beforeEach(() => vi.clearAllMocks());
afterEach(() => vi.unstubAllGlobals());

// GainForest's sitemap is another site's answer: whoever serves it must not
// be able to send this server elsewhere, or make it read or cache without end.
describe("getAlsoOn's GainForest sitemap", () => {
  it("links a page the sitemap lists, asking every read to refuse redirects", async () => {
    const requests = serveGainforest(1, accountLocs([ACCOUNT]));
    expect(await gainforestLink()).toBe(PAGE);
    expect(requests.map((request) => request.redirect)).toEqual(["error", "error"]);
    expect(mocks.cacheLife).toHaveBeenCalledWith("days");
  });

  it("reads at most 24 of the files the index lists, however many it lists", async () => {
    const requests = serveGainforest(100, accountLocs([ACCOUNT]));
    expect(await gainforestLink()).toBe(PAGE);
    expect(requests).toHaveLength(1 + 24);
  });

  it("fails on a file over 8 MiB, and keeps that failure for minutes, not days", async () => {
    serveGainforest(1, accountLocs([ACCOUNT]) + " ".repeat(8 * 1024 * 1024));
    expect(await gainforestLink()).toBeUndefined();
    expect(mocks.cacheLife).toHaveBeenCalledWith("minutes");
    expect(mocks.cacheLife).not.toHaveBeenCalledWith("days");
    expect(mocks.logError).toHaveBeenCalledWith(
      "[also-on] GainForest unavailable",
      expect.anything(),
      undefined,
    );
  });

  it("fails on a list of pages too large for one cache entry (1 MiB)", async () => {
    const dids = Array.from({ length: 40_000 }, (_, i) => `did:plc:${String(i).padStart(24, "0")}`);
    serveGainforest(1, accountLocs([ACCOUNT, ...dids]));
    expect(await gainforestLink()).toBeUndefined();
    expect(mocks.cacheLife).toHaveBeenCalledWith("minutes");
  });
});
