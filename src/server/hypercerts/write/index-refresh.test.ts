import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ waitForIndex: vi.fn(), updateTag: vi.fn() }));

vi.mock("next/cache", () => ({ updateTag: mocks.updateTag }));
vi.mock("@/server/hypercerts/write/index-wait", () => ({ waitForIndex: mocks.waitForIndex }));

import { waitAndExpire } from "./index-refresh";

describe("waitAndExpire", () => {
  beforeEach(() => vi.clearAllMocks());

  it("expires the tags only after the wait, and says whether the index caught up", async () => {
    const order: string[] = [];
    mocks.waitForIndex.mockImplementation(async () => {
      order.push("wait");
      return true;
    });
    mocks.updateTag.mockImplementation((tag: string) => order.push(tag));
    const check = async () => true;

    expect(await waitAndExpire(check, ["actor:did:plc:a", "explore"], 5_000)).toBe(true);
    expect(mocks.waitForIndex).toHaveBeenCalledWith(check, 5_000);
    expect(order).toEqual(["wait", "actor:did:plc:a", "explore"]);
  });

  it("still expires the tags when the index was slower than the wait", async () => {
    mocks.waitForIndex.mockResolvedValue(false);
    expect(await waitAndExpire(async () => false, ["feed:did:plc:a"])).toBe(false);
    expect(mocks.updateTag).toHaveBeenCalledWith("feed:did:plc:a");
  });
});
