// Shared teardown for server boundary tests (*.server.test.ts): restores
// globals, env vars, spies, and timers after every test.

import { afterEach, vi } from "vitest";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});
