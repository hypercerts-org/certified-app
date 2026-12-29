import { type FixedClock, useFixedClock } from "@test/clock";
import { beforeEach, describe, expect, it, vi } from "vitest";

const updateTag = vi.hoisted(() => vi.fn());
vi.mock("next/cache", () => ({ updateTag }));

import { waitAndExpire } from "./index-refresh";

const TAGS = ["actor:did:plc:a", "explore"];

// Expired any earlier, a page would be cached again from the index without the write.
describe("waitAndExpire", () => {
  let clock: FixedClock;

  beforeEach(() => {
    vi.clearAllMocks();
    clock = useFixedClock();
  });

  it("expires the tags only once the index shows the write", async () => {
    let indexed = false;
    const shown = waitAndExpire(async () => indexed, TAGS);

    await clock.advance(1_000);
    expect(updateTag).not.toHaveBeenCalled();

    indexed = true;
    await clock.advance(1_000);
    expect(updateTag.mock.calls.flat()).toEqual(TAGS);
    expect(await shown).toBe(true);
  });

  it("expires them at the timeout too, and says the index was slower", async () => {
    const shown = waitAndExpire(async () => false, TAGS, 10_000);

    await clock.advance(9_000);
    expect(updateTag).not.toHaveBeenCalled();

    await clock.advance(1_000);
    expect(updateTag.mock.calls.flat()).toEqual(TAGS);
    expect(await shown).toBe(false);
  });
});
