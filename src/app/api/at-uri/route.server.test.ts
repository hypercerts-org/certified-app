import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PRIVATE_NO_STORE_HEADERS, PUBLIC_CACHE_HEADERS } from "@/server/http/api-response";

const SAMPLE_DID = "did:plc:4e6f7ttsgwnupd7w3rhpkxvc";

const mocks = vi.hoisted(() => ({
  countInWindow: vi.fn(),
  resolveSegmentDid: vi.fn(),
  getActor: vi.fn(),
  getList: vi.fn(),
  logError: vi.fn(),
}));

vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>();
  return { ...actual, connection: async () => {} };
});
vi.mock("@/server/valkey", () => ({
  countInWindow: mocks.countInWindow,
  StoreUnavailableError: class StoreUnavailableError extends Error {},
}));
vi.mock("@/server/hypercerts/queries", () => ({
  resolveSegmentDid: mocks.resolveSegmentDid,
  getActor: mocks.getActor,
  getList: mocks.getList,
}));
vi.mock("@/server/telemetry/log", () => ({ logError: mocks.logError }));

import { GET } from "./route";

function req(path: string) {
  const url = new URL("https://certified.app/api/at-uri");
  url.searchParams.set("path", path);
  return new NextRequest(url);
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.countInWindow.mockResolvedValue(1);
  mocks.getActor.mockResolvedValue({ did: SAMPLE_DID, handle: "forest.certified.one" });
  mocks.resolveSegmentDid.mockResolvedValue(SAMPLE_DID);
  mocks.getList.mockResolvedValue(null);
});

describe("GET /api/at-uri", () => {
  it("redirects an activity AT-URI to the author's verified handle URL with public cache headers", async () => {
    const res = await GET(req(`/at://${SAMPLE_DID}/org.hypercerts.claim.activity/3mm6gvnxpsn2o`));
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("/forest.certified.one/activity/3mm6gvnxpsn2o");
    expect(res.headers.get("cache-control")).toBe(PUBLIC_CACHE_HEADERS["Cache-Control"]);
    expect(mocks.getList).not.toHaveBeenCalled();
  });

  it("falls back to the DID with public cache headers when the account has no verified handle", async () => {
    mocks.getActor.mockResolvedValueOnce({ did: SAMPLE_DID, handle: null });
    const res = await GET(req(`/at:/${SAMPLE_DID}/org.hypercerts.claim.activity/3mm6gvnxpsn2o`));
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe(`/${SAMPLE_DID}/activity/3mm6gvnxpsn2o`);
    expect(res.headers.get("cache-control")).toBe(PUBLIC_CACHE_HEADERS["Cache-Control"]);
  });

  it("marks handle-lookup failures as private no-store so transient timeouts are never CDN-cached", async () => {
    mocks.getActor.mockRejectedValueOnce(new Error("API unavailable"));
    const res = await GET(req(`/at://${SAMPLE_DID}/org.hypercerts.claim.activity/3mm6gvnxpsn2o`));
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe(`/${SAMPLE_DID}/activity/3mm6gvnxpsn2o`);
    expect(res.headers.get("cache-control")).toBe(PRIVATE_NO_STORE_HEADERS["Cache-Control"]);
  });

  it("routes org.hypercerts.collection to /project by default and /lists when indexed as a list", async () => {
    const projectRes = await GET(
      req(`/at://${SAMPLE_DID}/org.hypercerts.collection/3mmeoo5h2ws2q`),
    );
    expect(projectRes.status).toBe(307);
    expect(projectRes.headers.get("location")).toBe("/forest.certified.one/project/3mmeoo5h2ws2q");
    expect(projectRes.headers.get("cache-control")).toBe(PUBLIC_CACHE_HEADERS["Cache-Control"]);

    mocks.getList.mockResolvedValueOnce({
      uri: `at://${SAMPLE_DID}/org.hypercerts.collection/3list1`,
    });
    const listRes = await GET(req(`/at://${SAMPLE_DID}/org.hypercerts.collection/3list1`));
    expect(listRes.status).toBe(307);
    expect(listRes.headers.get("location")).toBe("/forest.certified.one/lists/3list1");
    expect(listRes.headers.get("cache-control")).toBe(PUBLIC_CACHE_HEADERS["Cache-Control"]);
  });

  it("degrades to /project with private no-store headers when getList fails", async () => {
    mocks.getList.mockRejectedValueOnce(new Error("API unavailable"));
    const res = await GET(req(`/at://${SAMPLE_DID}/org.hypercerts.collection/3list1`));
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("/forest.certified.one/project/3list1");
    expect(res.headers.get("cache-control")).toBe(PRIVATE_NO_STORE_HEADERS["Cache-Control"]);
  });

  it("skips external lookups for non-collection handle AT-URIs", async () => {
    const res = await GET(req("/at://MaEarth.com/org.hypercerts.claim.activity/3mm6gvnxpsn2o"));
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("/maearth.com/activity/3mm6gvnxpsn2o");
    expect(res.headers.get("cache-control")).toBe(PUBLIC_CACHE_HEADERS["Cache-Control"]);
    expect(mocks.resolveSegmentDid).not.toHaveBeenCalled();
    expect(mocks.getActor).not.toHaveBeenCalled();
    expect(mocks.getList).not.toHaveBeenCalled();
  });

  it("resolves handle collections via DID to distinguish lists from projects", async () => {
    mocks.getList.mockResolvedValueOnce({
      uri: `at://${SAMPLE_DID}/org.hypercerts.collection/3list1`,
    });
    const res = await GET(req("/at://MaEarth.com/org.hypercerts.collection/3list1"));
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("/maearth.com/lists/3list1");
    expect(res.headers.get("cache-control")).toBe(PUBLIC_CACHE_HEADERS["Cache-Control"]);
    expect(mocks.resolveSegmentDid).toHaveBeenCalledWith("maearth.com");
    expect(mocks.getList).toHaveBeenCalledWith(SAMPLE_DID, "3list1");
    expect(mocks.getActor).not.toHaveBeenCalled();
  });

  it("degrades unknown handle collections to /project with private no-store headers", async () => {
    mocks.resolveSegmentDid.mockResolvedValueOnce(null);
    const res = await GET(req("/at://unknown.example/org.hypercerts.collection/3proj1"));
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("/unknown.example/project/3proj1");
    expect(res.headers.get("cache-control")).toBe(PRIVATE_NO_STORE_HEADERS["Cache-Control"]);
    expect(mocks.getList).not.toHaveBeenCalled();
  });

  it("opens the profile feed for the activity collection, which has no standalone tab", async () => {
    const res = await GET(req("/at:/maearth.com/org.hypercerts.claim.activity"));
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("/maearth.com");
  });

  it("redirects badge definitions, collection tabs, and repo-only profiles to canonical handle URLs", async () => {
    const badgeRes = await GET(
      req(`/at://${SAMPLE_DID}/app.certified.badge.definition/3mz62dbgyff2t`),
    );
    expect(badgeRes.status).toBe(307);
    expect(badgeRes.headers.get("location")).toBe("/forest.certified.one/badge/3mz62dbgyff2t");

    const tabRes = await GET(req(`/at://${SAMPLE_DID}/app.certified.badge.definition`));
    expect(tabRes.status).toBe(307);
    expect(tabRes.headers.get("location")).toBe("/forest.certified.one/badges/issued");

    const profileRes = await GET(req(`/at://${SAMPLE_DID}`));
    expect(profileRes.status).toBe(307);
    expect(profileRes.headers.get("location")).toBe("/forest.certified.one");

    const receiptRes = await GET(req(`/at://${SAMPLE_DID}/org.hypercerts.funding.receipt/3abc`));
    expect(receiptRes.status).toBe(307);
    expect(receiptRes.headers.get("location")).toBe("/forest.certified.one/receipt/3abc");

    const fundingTabRes = await GET(req(`/at://${SAMPLE_DID}/org.hypercerts.funding.receipt`));
    expect(fundingTabRes.status).toBe(307);
    expect(fundingTabRes.headers.get("location")).toBe("/forest.certified.one/funding");
  });

  it("reads the original pathname when invoked via a proxy rewrite and ignores ?path= spoofing", async () => {
    const res = await GET(
      new NextRequest(
        `https://certified.app/at:/${SAMPLE_DID}/org.hypercerts.claim.activity/3mm6gvnxpsn2o?path=/at://did:plc:evil00000000000000000000`,
      ),
    );
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("/forest.certified.one/activity/3mm6gvnxpsn2o");
  });

  it("returns 404 with private no-store headers for invalid or unsupported AT-URIs", async () => {
    const res = await GET(req(`/at://${SAMPLE_DID}/org.hypercerts.context.measurement/3abc`));
    expect(res.status).toBe(404);
    expect(res.headers.get("cache-control")).toBe(PRIVATE_NO_STORE_HEADERS["Cache-Control"]);
  });

  it("returns 429 with private no-store headers when per-IP lookup limit is exceeded", async () => {
    mocks.countInWindow.mockResolvedValueOnce(61);
    const res = await GET(req(`/at://${SAMPLE_DID}/org.hypercerts.claim.activity/3mm6gvnxpsn2o`));
    expect(res.status).toBe(429);
    expect(res.headers.get("cache-control")).toBe(PRIVATE_NO_STORE_HEADERS["Cache-Control"]);
    expect(mocks.getActor).not.toHaveBeenCalled();
  });
});
