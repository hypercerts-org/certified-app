import { useFixedClock } from "@test/clock";
import { describe, expect, it, vi } from "vitest";
import { ReadPagesTruncatedError, readPages } from "./read-pages";

describe("readPages", () => {
  it("reads all pages until the cursor is absent and reports more: false", async () => {
    const cursors: (string | undefined)[] = [];
    const result = await readPages(
      async (cursor) => {
        cursors.push(cursor);
        if (!cursor) return { items: ["a", "b"], cursor: "p2" };
        return { items: ["c"], cursor: undefined };
      },
      { pages: 10, onLimit: "return-truncated" },
    );
    expect(cursors).toEqual([undefined, "p2"]);
    expect(result).toEqual({ items: ["a", "b", "c"], more: false, outOfTime: false });
  });

  it("stops at the page cap with more: true when a cursor remains", async () => {
    const load = vi.fn(async (cursor: string | undefined) => {
      const page = cursor ? Number(cursor) : 1;
      return { items: [page], cursor: String(page + 1) };
    });

    const result = await readPages(load, { pages: 3, onLimit: "return-truncated" });
    expect(load).toHaveBeenCalledTimes(3);
    expect(result).toEqual({ items: [1, 2, 3], more: true, outOfTime: false });
  });

  it("stops at the item cap with more: true without reading another page", async () => {
    const load = vi.fn(async (cursor: string | undefined) => {
      const page = cursor ? Number(cursor) : 1;
      return { items: [page * 10, page * 10 + 1], cursor: String(page + 1) };
    });

    const result = await readPages(load, { items: 4, onLimit: "return-truncated" });
    expect(load).toHaveBeenCalledTimes(2);
    expect(result).toEqual({ items: [10, 11, 20, 21], more: true, outOfTime: false });
  });

  it("marks a repeated cursor as incomplete instead of certifying a partial list", async () => {
    const load = vi
      .fn<Parameters<typeof readPages<string>>[0]>()
      .mockResolvedValueOnce({ items: ["a"], cursor: "stuck" })
      .mockResolvedValueOnce({ items: ["b"], cursor: "stuck" });

    const result = await readPages(load, { pages: 10, onLimit: "return-truncated" });
    expect(load).toHaveBeenCalledTimes(2);
    expect(result).toEqual({ items: ["a", "b"], more: true, outOfTime: false });
    await expect(
      readPages(async () => ({ items: [], cursor: "stuck" }), { onLimit: "throw", pages: 10 }),
    ).rejects.toMatchObject({ reason: "cursor", pages: 2 });
  });

  it("stops with more: true when budgetMs elapses while a cursor remains", async () => {
    const clock = useFixedClock();
    const load = vi.fn(async (cursor: string | undefined) => {
      const page = cursor ? Number(cursor) : 1;
      // Each page consumes 60ms of wall time; after 2 pages (120ms) the 100ms budget is spent.
      await clock.advance(60);
      return { items: [page], cursor: String(page + 1) };
    });

    const result = await readPages(load, {
      pages: 10,
      budgetMs: 100,
      onLimit: "return-truncated",
    });
    expect(load).toHaveBeenCalledTimes(2);
    expect(result).toEqual({ items: [1, 2], more: true, outOfTime: true });
  });

  it("applies the default 15s budgetMs when omitted so slow paging cannot run unbounded", async () => {
    const clock = useFixedClock();
    const load = vi.fn(async (cursor: string | undefined) => {
      const page = cursor ? Number(cursor) : 1;
      // 8s per page crosses the default 15s ceiling after 2 pages (16s).
      await clock.advance(8_000);
      return { items: [page], cursor: String(page + 1) };
    });

    const result = await readPages(load, { pages: 100, onLimit: "return-truncated" });
    expect(load).toHaveBeenCalledTimes(2);
    expect(result).toEqual({ items: [1, 2], more: true, outOfTime: true });
  });

  it("returns more: false if the page that crosses budgetMs already had no next cursor", async () => {
    const clock = useFixedClock();
    const load = vi.fn(async () => {
      await clock.advance(200);
      return { items: ["only"], cursor: undefined };
    });

    const result = await readPages(load, {
      pages: 10,
      budgetMs: 100,
      onLimit: "return-truncated",
    });
    expect(load).toHaveBeenCalledTimes(1);
    expect(result).toEqual({ items: ["only"], more: false, outOfTime: false });
  });

  it("returns the complete item array when onLimit is throw and paging finishes", async () => {
    const items = await readPages(
      async (cursor) =>
        cursor ? { items: ["c"], cursor: undefined } : { items: ["a", "b"], cursor: "p2" },
      { pages: 10, onLimit: "throw" },
    );
    expect(items).toEqual(["a", "b", "c"]);
  });

  it("throws ReadPagesTruncatedError when onLimit is throw and pages, items, or budgetMs is hit", async () => {
    const clock = useFixedClock();
    const endless = async (cursor: string | undefined) => {
      const page = cursor ? Number(cursor) : 1;
      return { items: [page, page * 10], cursor: String(page + 1) };
    };

    await expect(readPages(endless, { pages: 2, onLimit: "throw" })).rejects.toThrow(
      ReadPagesTruncatedError,
    );
    await expect(readPages(endless, { items: 4, onLimit: "throw" })).rejects.toMatchObject({
      name: "ReadPagesTruncatedError",
      reason: "items",
      pages: 2,
      items: 4,
    });

    const slow = async (cursor: string | undefined) => {
      const page = cursor ? Number(cursor) : 1;
      await clock.advance(8_000);
      return { items: [page], cursor: String(page + 1) };
    };
    await expect(readPages(slow, { pages: 10, onLimit: "throw" })).rejects.toMatchObject({
      name: "ReadPagesTruncatedError",
      reason: "budgetMs",
      pages: 2,
      items: 2,
    });
  });
});
