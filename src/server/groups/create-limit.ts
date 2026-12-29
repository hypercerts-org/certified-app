// How many organizations one account may create in an hour: each is a new
// account on the Certified PDS and a group on CGS.
import "server-only";

import type { Did } from "@/lib/records/identifiers";
import { logError } from "@/server/telemetry/log";
import { countInWindow, StoreUnavailableError, undoCountInWindow } from "@/server/valkey";

const MAX_PER_HOUR = 5;
const WINDOW_SECONDS = 3_600;
const getLimitName = (callerDid: Did) => `write:group-create:${callerDid}`;

/** Counts one more organization for `callerDid`, and says whether it may be created. */
export async function consumeGroupCreateLimit(
  callerDid: Did,
): Promise<"ok" | "limited" | "unavailable"> {
  try {
    const count = await countInWindow(getLimitName(callerDid), WINDOW_SECONDS);
    return count <= MAX_PER_HOUR ? "ok" : "limited";
  } catch (err) {
    if (!(err instanceof StoreUnavailableError)) {
      logError("[groups] group creation rate limit check failed", err);
    }
    return "unavailable";
  }
}

/** Takes back an organization `consumeGroupCreateLimit` counted, when CGS refused to create it. */
export async function releaseGroupCreateLimit(callerDid: Did): Promise<void> {
  await undoCountInWindow(getLimitName(callerDid), WINDOW_SECONDS).catch((err) =>
    logError("[groups] group creation count not given back", err),
  );
}
