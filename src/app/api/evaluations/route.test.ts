import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  listActorEvaluations: vi.fn(),
  logError: vi.fn(),
}));

vi.mock("@/server/hypercerts/queries", () => ({
  listActorEvaluations: mocks.listActorEvaluations,
}));
vi.mock("@/server/telemetry/log", () => ({ logError: mocks.logError }));

const { GET } = await import("./route");

const validDid = "did:plc:user11111111111111111111";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("GET /api/evaluations", () => {
  it("rejects missing or invalid actor DID with 400 without querying the API", async () => {
    const missing = await GET(new NextRequest("http://localhost:3000/api/evaluations"));
    expect(missing.status).toBe(400);
    expect(await missing.json()).toEqual({ error: "InvalidActor" });

    const invalid = await GET(
      new NextRequest("http://localhost:3000/api/evaluations?actor=not-a-did"),
    );
    expect(invalid.status).toBe(400);
    expect(await invalid.json()).toEqual({ error: "InvalidActor" });

    expect(mocks.listActorEvaluations).not.toHaveBeenCalled();
  });

  it("returns cacheable evaluations JSON and forwards a valid cursor", async () => {
    mocks.listActorEvaluations.mockResolvedValueOnce({
      items: [{ uri: `at://${validDid}/org.hypercerts.context.evaluation/e1` }],
      cursor: "next_2",
    });

    const res = await GET(
      new NextRequest(`http://localhost:3000/api/evaluations?actor=${validDid}&cursor=page_1`),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toContain("s-maxage=60");
    expect(mocks.listActorEvaluations).toHaveBeenCalledWith(validDid, "page_1");
    expect(await res.json()).toEqual({
      items: [{ uri: `at://${validDid}/org.hypercerts.context.evaluation/e1` }],
      cursor: "next_2",
    });
  });

  it("drops overlong cursors before calling listActorEvaluations", async () => {
    mocks.listActorEvaluations.mockResolvedValueOnce({ items: [], cursor: null });
    const hugeCursor = "a".repeat(8193);
    const res = await GET(
      new NextRequest(
        `http://localhost:3000/api/evaluations?actor=${validDid}&cursor=${hugeCursor}`,
      ),
    );
    expect(res.status).toBe(200);
    expect(mocks.listActorEvaluations).toHaveBeenCalledWith(validDid, undefined);
  });

  it("returns 503 with private no-store when upstream fails", async () => {
    mocks.listActorEvaluations.mockRejectedValueOnce(new Error("indexer unavailable"));
    const res = await GET(
      new NextRequest(`http://localhost:3000/api/evaluations?actor=${validDid}`),
    );
    expect(res.status).toBe(503);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(await res.json()).toEqual({ error: "Unavailable" });
  });
});
