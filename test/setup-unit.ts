// Shared teardown for pure unit tests (*.unit.test.ts): guarantees isolation
// inside the non-isolated worker pool.

import { afterEach, vi } from "vitest";

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});
