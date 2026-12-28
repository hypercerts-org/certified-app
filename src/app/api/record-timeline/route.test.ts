import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ getTimelinePage: vi.fn(), mayEditAccount: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/server/hypercerts/queries/event-pages", () => ({
  getTimelinePage: mocks.getTimelinePage,
}));
vi.mock("@/server/hypercerts/queries", () => import("@/server/hypercerts/queries/timeline-access"));
vi.mock("@/server/groups/memberships", () => ({ mayEditAccount: mocks.mayEditAccount }));
vi.mock("@/server/auth/dal", () => ({ SessionUnavailableError: class extends Error {} }));
vi.mock("@/server/telemetry/log", () => ({ logError: vi.fn() }));
const { GET } = await import("./route");
const root = "at://did:web:project.test/org.hypercerts.collection/one";
const request = (uri: string, cursor: string) =>
  GET(
    new NextRequest(`http://localhost/api/record-timeline?${new URLSearchParams({ uri, cursor })}`),
  );

describe("timeline pagination", () => {
  beforeEach(() => vi.clearAllMocks());
  it("rejects unrelated subjects or a missing or malformed Views cursor before a read", async () => {
    for (const [uri, cursor] of [
      [root, ""],
      [root, "views_"],
      [root, "views_../"],
      [root, "legacy"],
      [root.replace("org.hypercerts.collection", "app.certified.graph.follow"), "views_next"],
    ]) {
      expect((await request(uri, cursor)).status).toBe(400);
    }
    expect(mocks.getTimelinePage).not.toHaveBeenCalled();
  });
  it("rechecks permissions by update author on every visit and never caches them publicly", async () => {
    const items = ["a", "b", "a"].map((did, i) => ({
      kind: "update",
      update: { uri: `at://did:web:${did}.test/org.hypercerts.context.attachment/${i}` },
    }));
    mocks.getTimelinePage.mockResolvedValue({ items, cursor: null });
    mocks.mayEditAccount.mockImplementation(async (did: string) => did === "did:web:a.test");
    const page = await request(root, "views_next");
    expect(page.headers.get("cache-control")).toBe("private, no-store");
    expect(mocks.getTimelinePage).toHaveBeenCalledWith(root, "views_next", undefined);
    expect(mocks.mayEditAccount).toHaveBeenCalledTimes(2);
    expect(await page.json()).toMatchObject({
      items: [{ editable: true }, { editable: false }, { editable: true }],
    });
    mocks.mayEditAccount.mockResolvedValue(false);
    expect(await (await request(root, "views_next")).json()).toMatchObject({
      items: [{ editable: false }, { editable: false }, { editable: false }],
    });
    expect(items[0]).not.toHaveProperty("editable");
  });
});
