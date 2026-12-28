// The end of every write's Server Action (README, "Showing your own writes"):
// wait for the index to show the write, then expire the cached pages it
// changes, so the action returns with them re-rendered from the index.
import "server-only";

import { updateTag } from "next/cache";
import { waitForIndex } from "@/server/hypercerts/write/index-wait";

/**
 * Waits for `indexed` (as `waitForIndex`, up to `timeoutMs` when given), then
 * expires `tagged` whether or not the index caught up. Resolves whether it did.
 */
export async function waitAndExpire(
  indexed: () => Promise<boolean>,
  tagged: Iterable<string>,
  timeoutMs?: number,
): Promise<boolean> {
  const shown = await waitForIndex(indexed, timeoutMs);
  for (const tag of tagged) updateTag(tag);
  return shown;
}
