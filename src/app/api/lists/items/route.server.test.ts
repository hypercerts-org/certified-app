import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PRIVATE_NO_STORE_HEADERS, PUBLIC_CACHE_HEADERS } from "@/server/http/api-response";

const mocks = vi.hoisted(() => ({
  getList: vi.fn(),
  getListItems: vi.fn(),
  logError: vi.fn(),
}));

vi.mock("@/server/hypercerts/queries", () => ({
  getList: mocks.getList,
  getListItems: mocks.getListItems,
}));
vi.mock("@/server/telemetry/log", () => ({ logError: mocks.logError }));

const { GET } = await import("./route");

const DID = "did:plc:user11111111111111111111";
const LIST_URI = `at://${DID}/org.hypercerts.collection/3list123`;

beforeEach(() => {
  vi.resetAllMocks();
});

describe("GET /api/lists/items", () => {
  it("rejects missing, malformed, or non-collection list URIs with 400", async () => {
    for (const list of ["", "not-an-uri", `at://${DID}/org.hypercerts.claim.activity/3act123`]) {
      const res = await GET(
        new NextRequest(`http://localhost:3000/api/lists/items?list=${encodeURIComponent(list)}`),
      );
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: "InvalidList" });
    }
    expect(mocks.getList).not.toHaveBeenCalled();
  });

  it.each([
    "",
    " ",
    "0x10",
    "1e30",
    "1e2",
    "-1",
    "-0",
    "+5",
    "1.5",
    "1.0",
    "abc",
    "9007199254740992",
  ])("rejects non-decimal or unsafe cursor values (%j) with 400", async (cursor) => {
    const res = await GET(
      new NextRequest(
        `http://localhost:3000/api/lists/items?list=${encodeURIComponent(LIST_URI)}&cursor=${encodeURIComponent(cursor)}`,
      ),
    );

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "InvalidCursor" });
    expect(mocks.getList).not.toHaveBeenCalled();
  });

  it("returns 404 when the list does not exist", async () => {
    mocks.getList.mockResolvedValueOnce(null);

    const res = await GET(
      new NextRequest(`http://localhost:3000/api/lists/items?list=${encodeURIComponent(LIST_URI)}`),
    );

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "ListNotFound" });
    expect(mocks.getListItems).not.toHaveBeenCalled();
  });

  it("defaults absent cursor to 0, accepts valid decimal offsets, and returns public cache headers", async () => {
    const list = { uri: LIST_URI, items: [] };
    mocks.getList.mockResolvedValue(list);
    mocks.getListItems.mockResolvedValue({ items: [{ uri: "item-1" }], cursor: "25" });

    const defaultRes = await GET(
      new NextRequest(`http://localhost:3000/api/lists/items?list=${encodeURIComponent(LIST_URI)}`),
    );
    expect(defaultRes.status).toBe(200);
    expect(defaultRes.headers.get("cache-control")).toBe(PUBLIC_CACHE_HEADERS["Cache-Control"]);
    expect(mocks.getList).toHaveBeenCalledWith(DID, "3list123");
    expect(mocks.getListItems).toHaveBeenCalledWith(list, 0);
    expect(await defaultRes.json()).toEqual({ items: [{ uri: "item-1" }], cursor: "25" });

    const pagedRes = await GET(
      new NextRequest(
        `http://localhost:3000/api/lists/items?list=${encodeURIComponent(LIST_URI)}&cursor=25`,
      ),
    );
    expect(pagedRes.status).toBe(200);
    expect(mocks.getListItems).toHaveBeenLastCalledWith(list, 25);
  });

  it("returns 503 with private no-store when upstream fails", async () => {
    mocks.getList.mockRejectedValueOnce(new Error("indexer down"));

    const res = await GET(
      new NextRequest(`http://localhost:3000/api/lists/items?list=${encodeURIComponent(LIST_URI)}`),
    );

    expect(res.status).toBe(503);
    expect(res.headers.get("cache-control")).toBe(PRIVATE_NO_STORE_HEADERS["Cache-Control"]);
    expect(await res.json()).toEqual({ error: "Unavailable" });
  });
});
