import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getHandle: vi.fn(),
  getDid: vi.fn(),
  getList: vi.fn(),
}));

vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>();
  return { ...actual, connection: vi.fn(async () => {}) };
});
vi.mock("@/lib/identity", () => ({
  getHandle: mocks.getHandle,
  getDid: mocks.getDid,
}));
vi.mock("@/lib/hypercerts/queries", () => ({
  getList: mocks.getList,
}));

import { GET } from "./route";

function req(path: string) {
  const url = new URL("https://certified.app/api/at-uri");
  url.searchParams.set("path", path);
  return new NextRequest(url);
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getHandle.mockResolvedValue("forest.certified.one");
  mocks.getDid.mockResolvedValue("did:plc:4e6f7ttsgwnupd7w3rhpkxvc");
  mocks.getList.mockResolvedValue(null);
});

describe("GET /api/at-uri", () => {
  it("redirects an activity AT-URI to the author's verified handle URL", async () => {
    const res = await GET(
      req("/at://did:plc:4e6f7ttsgwnupd7w3rhpkxvc/org.hypercerts.claim.activity/3mm6gvnxpsn2o"),
    );
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("/forest.certified.one/activity/3mm6gvnxpsn2o");
  });

  it("falls back to the DID when the handle is unverified or unavailable", async () => {
    mocks.getHandle.mockResolvedValueOnce(null);
    const res = await GET(
      req("/at:/did:plc:4e6f7ttsgwnupd7w3rhpkxvc/org.hypercerts.claim.activity/3mm6gvnxpsn2o"),
    );
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe(
      "/did:plc:4e6f7ttsgwnupd7w3rhpkxvc/activity/3mm6gvnxpsn2o",
    );
  });

  it("routes org.hypercerts.collection to /project by default and /lists when indexed as a list", async () => {
    const projectRes = await GET(
      req("/at://did:plc:4e6f7ttsgwnupd7w3rhpkxvc/org.hypercerts.collection/3mmeoo5h2ws2q"),
    );
    expect(projectRes.status).toBe(307);
    expect(projectRes.headers.get("location")).toBe("/forest.certified.one/project/3mmeoo5h2ws2q");

    mocks.getList.mockResolvedValueOnce({
      uri: "at://did:plc:4e6f7ttsgwnupd7w3rhpkxvc/org.hypercerts.collection/3list1",
    });
    const listRes = await GET(
      req("/at://did:plc:4e6f7ttsgwnupd7w3rhpkxvc/org.hypercerts.collection/3list1"),
    );
    expect(listRes.status).toBe(307);
    expect(listRes.headers.get("location")).toBe("/forest.certified.one/lists/3list1");
  });

  it("redirects badge definitions and repo-only profiles to canonical handle URLs", async () => {
    const badgeRes = await GET(
      req("/at://did:plc:4e6f7ttsgwnupd7w3rhpkxvc/app.certified.badge.definition/3mz62dbgyff2t"),
    );
    expect(badgeRes.status).toBe(307);
    expect(badgeRes.headers.get("location")).toBe("/forest.certified.one/badge/3mz62dbgyff2t");

    const profileRes = await GET(req("/at://did:plc:4e6f7ttsgwnupd7w3rhpkxvc"));
    expect(profileRes.status).toBe(307);
    expect(profileRes.headers.get("location")).toBe("/forest.certified.one");
  });

  it("reads the original pathname when invoked via a proxy rewrite and ignores ?path= spoofing", async () => {
    const res = await GET(
      new NextRequest(
        "https://certified.app/at:/did:plc:4e6f7ttsgwnupd7w3rhpkxvc/org.hypercerts.claim.activity/3mm6gvnxpsn2o?path=/at://did:plc:evil",
      ),
    );
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("/forest.certified.one/activity/3mm6gvnxpsn2o");
  });

  it("returns 404 for invalid or unsupported AT-URIs", async () => {
    const res = await GET(
      req("/at://did:plc:4e6f7ttsgwnupd7w3rhpkxvc/org.hypercerts.funding.receipt/3abc"),
    );
    expect(res.status).toBe(404);
  });
});
