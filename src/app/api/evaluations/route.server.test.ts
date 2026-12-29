import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PRIVATE_NO_STORE_HEADERS, PUBLIC_CACHE_HEADERS } from "@/server/http/api-response";

const mocks = vi.hoisted(() => ({
  getActorEvaluations: vi.fn(),
  logError: vi.fn(),
}));

vi.mock("@/server/hypercerts/queries", () => ({
  getActorEvaluations: mocks.getActorEvaluations,
}));
vi.mock("@/server/telemetry/log", () => ({ logError: mocks.logError }));

const { GET } = await import("./route");

const validDid = "did:plc:user11111111111111111111";

beforeEach(() => {
  vi.resetAllMocks();
});

describe("GET /api/evaluations", () => {
  it("rejects missing or invalid actor DID with 400 without querying upstream", async () => {
    const missing = await GET(new NextRequest("http://localhost:3000/api/evaluations"));
    expect(missing.status).toBe(400);
    expect(await missing.json()).toEqual({ error: "InvalidActor" });

    const invalid = await GET(
      new NextRequest("http://localhost:3000/api/evaluations?actor=not-a-did"),
    );
    expect(invalid.status).toBe(400);
    expect(await invalid.json()).toEqual({ error: "InvalidActor" });
    expect(mocks.getActorEvaluations).not.toHaveBeenCalled();
  });

  it("returns publicly cached evaluations and forwards a valid cursor", async () => {
    mocks.getActorEvaluations.mockResolvedValueOnce({
      items: [{ uri: `at://${validDid}/org.hypercerts.context.evaluation/e1` }],
      cursor: "next_2",
    });

    const res = await GET(
      new NextRequest(`http://localhost:3000/api/evaluations?actor=${validDid}&cursor=page_1`),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe(PUBLIC_CACHE_HEADERS["Cache-Control"]);
    expect(mocks.getActorEvaluations).toHaveBeenCalledWith(validDid, "page_1");
    expect(await res.json()).toEqual({
      items: [{ uri: `at://${validDid}/org.hypercerts.context.evaluation/e1` }],
      cursor: "next_2",
    });
  });

  it("drops oversized cursors before calling getActorEvaluations", async () => {
    mocks.getActorEvaluations.mockResolvedValueOnce({ items: [], cursor: null });
    const hugeCursor = "a".repeat(8193);
    const res = await GET(
      new NextRequest(
        `http://localhost:3000/api/evaluations?actor=${validDid}&cursor=${hugeCursor}`,
      ),
    );
    expect(res.status).toBe(200);
    expect(mocks.getActorEvaluations).toHaveBeenCalledWith(validDid, undefined);
  });

  it("returns 503 with private no-store when upstream fails", async () => {
    mocks.getActorEvaluations.mockRejectedValueOnce(new Error("indexer unavailable"));
    const res = await GET(
      new NextRequest(`http://localhost:3000/api/evaluations?actor=${validDid}`),
    );
    expect(res.status).toBe(503);
    expect(res.headers.get("cache-control")).toBe(PRIVATE_NO_STORE_HEADERS["Cache-Control"]);
    expect(await res.json()).toEqual({ error: "Unavailable" });
  });
});
