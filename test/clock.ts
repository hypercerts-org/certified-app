// Deterministic clock fixture shared across unit, component, and server tests.
// The diagnostic runner overrides TEST_CLOCK_ISO across year-end, leap-day, and
// DST boundaries to catch hidden time/timezone dependence.

import { vi } from "vitest";

export const FIXED_NOW_ISO = process.env.TEST_CLOCK_ISO ?? "2026-06-15T12:00:00.000Z";
export const FIXED_NOW = new Date(FIXED_NOW_ISO);
export const FIXED_NOW_MS = FIXED_NOW.getTime();

export type FixedClock = {
  now: Date;
  advance: (ms: number) => Promise<void>;
  set: (iso: string) => void;
};

/** Installs fake timers pinned to a fixed moment. Restored automatically in setup afterEach. */
export function useFixedClock(iso = FIXED_NOW_ISO): FixedClock {
  const initial = new Date(iso);
  vi.useFakeTimers();
  vi.setSystemTime(initial);
  return {
    now: initial,
    async advance(ms: number) {
      await vi.advanceTimersByTimeAsync(ms);
    },
    set(nextIso: string) {
      vi.setSystemTime(new Date(nextIso));
    },
  };
}
