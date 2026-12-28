import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PRIVATE_NO_STORE_HEADERS } from "@/server/http/api-response";

const mocks = vi.hoisted(() => ({
  getTimelinePage: vi.fn(),
  mayEditAccount: vi.fn(),
  logError: vi.fn(),
}));

vi.mock("@/server/hypercerts/queries/event-pages", () => ({
  getTimelinePage: mocks.getTimelinePage,
}));
vi.mock("@/server/hypercerts/queries", () => import("@/server/hypercerts/queries/timeline-access"));
vi.mock("@/server/groups/memberships", () => ({ mayEditAccount: mocks.mayEditAccount }));
vi.mock("@/server/auth/dal", () => ({ SessionUnavailableError: class extends Error {} }));
vi.mock("@/server/telemetry/log", () => ({ logError: mocks.logError }));

const { GET } = await import("./route");

const root = "at://did:web:project.test/org.hypercerts.collection/one";

function request(uri: string, cursor: string) {
  return GET(
    new NextRequest(`http://localhost/api/record-timeline?${new URLSearchParams({ uri, cursor })}`),
  );
}

beforeEach(() => {
  vi.resetAllMocks();
});

describe("GET /api/record-timeline", () => {
  it("rejects non-timeline AT-URIs and missing or non-Views cursors with 400 before reading", async () => {
    for (const [uri, cursor] of [
      [root, ""],
      [root, "views_"],
      [root, "views_../"],
      [root, "legacy"],
      [root.replace("org.hypercerts.collection", "app.certified.graph.follow"), "views_next"],
    ]) {
      const res = await request(uri, cursor);
      expect(res.status).toBe(400);
      expect(res.headers.get("cache-control")).toBe(PRIVATE_NO_STORE_HEADERS["Cache-Control"]);
    }
    expect(mocks.getTimelinePage).not.toHaveBeenCalled();
  });

  it("checks mayEditAccount once per unique author on every visit, responds private no-store, and does not mutate cached items", async () => {
    const items = ["a", "b", "a"].map((did, i) => ({
      kind: "update",
      update: { uri: `at://did:web:${did}.test/org.hypercerts.context.attachment/${i}` },
    }));
    mocks.getTimelinePage.mockResolvedValue({ items, cursor: null });
    mocks.mayEditAccount.mockImplementation(async (did: string) => did === "did:web:a.test");

    const first = await request(root, "views_next");
    expect(first.status).toBe(200);
    expect(first.headers.get("cache-control")).toBe(PRIVATE_NO_STORE_HEADERS["Cache-Control"]);
    expect(mocks.getTimelinePage).toHaveBeenCalledWith(root, "views_next", undefined);
    expect(mocks.mayEditAccount).toHaveBeenCalledTimes(2);
    expect(await first.json()).toMatchObject({
      items: [{ editable: true }, { editable: false }, { editable: true }],
    });

    mocks.mayEditAccount.mockResolvedValue(false);
    const second = await request(root, "views_next");
    expect(second.status).toBe(200);
    expect(await second.json()).toMatchObject({
      items: [{ editable: false }, { editable: false }, { editable: false }],
    });
    expect(items[0]).not.toHaveProperty("editable");
  });
});
