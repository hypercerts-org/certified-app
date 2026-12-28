import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { readPages } = await import("./read-pages");

afterEach(() => {
  vi.useRealTimers();
});

describe("readPages", () => {
  it("reads all pages until the cursor is absent and reports more: false", async () => {
    const cursors: (string | undefined)[] = [];
    const result = await readPages(
      async (cursor) => {
        cursors.push(cursor);
        if (!cursor) return { items: ["a", "b"], cursor: "p2" };
        return { items: ["c"], cursor: undefined };
      },
      { pages: 10 },
    );
    expect(cursors).toEqual([undefined, "p2"]);
    expect(result).toEqual({ items: ["a", "b", "c"], more: false, outOfTime: false });
  });

  it("stops at the page cap with more: true when a cursor remains", async () => {
    const load = vi.fn(async (cursor: string | undefined) => {
      const page = cursor ? Number(cursor) : 1;
      return { items: [page], cursor: String(page + 1) };
    });

    const result = await readPages(load, { pages: 3 });
    expect(load).toHaveBeenCalledTimes(3);
    expect(result).toEqual({ items: [1, 2, 3], more: true, outOfTime: false });
  });

  it("stops at the item cap with more: true without reading another page", async () => {
    const load = vi.fn(async (cursor: string | undefined) => {
      const page = cursor ? Number(cursor) : 1;
      return { items: [page * 10, page * 10 + 1], cursor: String(page + 1) };
    });

    const result = await readPages(load, { items: 4 });
    expect(load).toHaveBeenCalledTimes(2);
    expect(result).toEqual({ items: [10, 11, 20, 21], more: true, outOfTime: false });
  });

  it("stops with more: false when the upstream repeats the same cursor", async () => {
    const load = vi
      .fn<Parameters<typeof readPages<string>>[0]>()
      .mockResolvedValueOnce({ items: ["a"], cursor: "stuck" })
      .mockResolvedValueOnce({ items: ["b"], cursor: "stuck" });

    const result = await readPages(load, { pages: 10 });
    expect(load).toHaveBeenCalledTimes(2);
    expect(result).toEqual({ items: ["a", "b"], more: false, outOfTime: false });
  });

  it("stops with more: true when budgetMs elapses while a cursor remains (#537)", async () => {
    vi.useFakeTimers();
    const load = vi.fn(async (cursor: string | undefined) => {
      const page = cursor ? Number(cursor) : 1;
      // Each page consumes 60ms of wall time; after 2 pages (120ms) the 100ms budget is spent.
      vi.advanceTimersByTime(60);
      return { items: [page], cursor: String(page + 1) };
    });

    const result = await readPages(load, { pages: 10, budgetMs: 100 });
    expect(load).toHaveBeenCalledTimes(2);
    expect(result).toEqual({ items: [1, 2], more: true, outOfTime: true });
  });

  it("returns more: false if the page that crosses budgetMs already had no next cursor", async () => {
    vi.useFakeTimers();
    const load = vi.fn(async () => {
      vi.advanceTimersByTime(200);
      return { items: ["only"], cursor: undefined };
    });

    const result = await readPages(load, { pages: 10, budgetMs: 100 });
    expect(load).toHaveBeenCalledTimes(1);
    expect(result).toEqual({ items: ["only"], more: false, outOfTime: false });
  });
});
