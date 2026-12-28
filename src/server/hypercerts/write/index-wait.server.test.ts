import { FIXED_NOW_MS, useFixedClock } from "@test/clock";
import { describe, expect, it, vi } from "vitest";
import { waitForIndex } from "./index-wait";

function elapsedMs(): number {
  const mocked = vi.getMockedSystemTime();
  if (!mocked) throw new Error("expected fake clock to be active");
  return mocked.getTime() - FIXED_NOW_MS;
}

describe("waitForIndex", () => {
  it("resolves immediately when the index already shows the write", async () => {
    useFixedClock();
    let checks = 0;

    const result = await waitForIndex(async () => {
      checks++;
      return true;
    });

    expect(result).toBe(true);
    expect(checks).toBe(1);
    expect(elapsedMs()).toBe(0);
  });

  it("polls with backoff and resolves true once the index catches up", async () => {
    const clock = useFixedClock();
    let checks = 0;
    let settled = false;

    const done = waitForIndex(async () => ++checks === 3).then((value) => {
      settled = true;
      return value;
    });

    // Backoff schedule: 0ms (check 1), 150ms (check 2), 450ms (check 3).
    await clock.advance(449);
    expect(settled).toBe(false);
    expect(checks).toBe(2);

    await clock.advance(1);
    expect(await done).toBe(true);
    expect(checks).toBe(3);
    expect(elapsedMs()).toBe(450);
  });

  it("polls repeatedly across the full 3s wait window before timing out", async () => {
    const clock = useFixedClock();
    const pollOffsets: number[] = [];
    let settled = false;

    const done = waitForIndex(async () => {
      pollOffsets.push(elapsedMs());
      return false;
    }).then((value) => {
      settled = true;
      return value;
    });

    // Mid-window: still polling, must not have given up early.
    await clock.advance(1_500);
    expect(settled).toBe(false);
    expect(pollOffsets.length).toBeGreaterThanOrEqual(3);

    // Exhaust the remaining 3s budget (polls at 0, 150, 450, 1050, 1850, 2650ms).
    await clock.advance(1_500);
    expect(await done).toBe(false);
    expect(settled).toBe(true);
    expect(pollOffsets.length).toBeGreaterThanOrEqual(2);
    expect(pollOffsets).toEqual([0, 150, 450, 1_050, 1_850, 2_650]);
    expect(pollOffsets[pollOffsets.length - 1]).toBeGreaterThanOrEqual(2_200);
    expect(pollOffsets[pollOffsets.length - 1]).toBeLessThanOrEqual(3_000);
  });

  it("respects a custom timeout budget", async () => {
    const clock = useFixedClock();
    const pollOffsets: number[] = [];

    const done = waitForIndex(async () => {
      pollOffsets.push(elapsedMs());
      return false;
    }, 500);

    await clock.advance(500);
    expect(await done).toBe(false);
    expect(pollOffsets).toEqual([0, 150, 450]);
  });

  it("treats a failing check as not yet indexed and succeeds on retry", async () => {
    const clock = useFixedClock();
    let checks = 0;

    const done = waitForIndex(async () => {
      if (++checks === 1) throw new Error("index unavailable");
      return true;
    });

    await clock.advance(150);
    expect(await done).toBe(true);
    expect(checks).toBe(2);
  });
});
