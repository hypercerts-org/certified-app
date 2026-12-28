// GET /api/workspace-history: later pages of a workspace's history
// ("Recent activity").

import { connection, type NextRequest } from "next/server";
import { isDid } from "@/lib/records/validate";
import { getUser } from "@/server/auth/dal";
import { getMemberships, mayPublishForAccount } from "@/server/groups/memberships";
import { apiUnavailable, jsonError, PRIVATE_NO_STORE_HEADERS } from "@/server/http/api-response";
import {
  getCombinedWorkspaceHistory,
  getWorkspaceHistory,
  type WorkspaceScope,
} from "@/server/hypercerts/queries";
import { countInWindow } from "@/server/valkey";

const MAX_HISTORY_CURSOR = 16_384;
const MAX_HISTORY_PAGES_PER_MINUTE = 30;

// A page at a cursor is never cached (see `getWorkspaceHistory`), and a combined
// history reads one for each account in it, so every signed-in account has a
// budget of requests. "Load more" stays far below it.
async function allowHistoryPage(did: string): Promise<boolean> {
  try {
    return (await countInWindow(`workspace-history:${did}`, 60)) <= MAX_HISTORY_PAGES_PER_MINUTE;
  } catch {
    // Valkey unavailable: answer anyway, as the other rate-limited reads do.
    return true;
  }
}

/**
 * GET /api/workspace-history?did=<did>&cursor=...
 *
 * Returns one page of a workspace's history for "Load more".
 * On a user's personal workspace (`did === user.did`), includes activity from
 * the groups they belong to. The records are public, but only the
 * account itself (or the group's members) can ask for them here.
 */
export async function GET(request: NextRequest) {
  await connection();
  const { searchParams } = request.nextUrl;
  const did = searchParams.get("did")?.trim() ?? "";
  if (!isDid(did)) return jsonError("InvalidDid", 400, PRIVATE_NO_STORE_HEADERS);

  const rawCursor = searchParams.get("cursor");
  const cursor = rawCursor && rawCursor.length <= MAX_HISTORY_CURSOR ? rawCursor : undefined;
  const rawScope = searchParams.get("scope");
  const scope: WorkspaceScope = rawScope === "groups" || rawScope === "personal" ? rawScope : "all";

  try {
    const user = await getUser();
    if (!user) return jsonError("Unauthorized", 401, PRIVATE_NO_STORE_HEADERS);
    if (!(await allowHistoryPage(user.did))) {
      return jsonError("RateLimited", 429, PRIVATE_NO_STORE_HEADERS);
    }
    if (!(await mayPublishForAccount(did))) {
      return jsonError("Forbidden", 403, PRIVATE_NO_STORE_HEADERS);
    }

    let page: Awaited<ReturnType<typeof getWorkspaceHistory>>;
    if (did === user.did && scope !== "personal") {
      const memberships = await getMemberships();
      if (memberships === "expired") {
        return Response.json(
          { error: "SessionExpired" },
          { status: 401, headers: PRIVATE_NO_STORE_HEADERS },
        );
      }
      const groupDids = Array.isArray(memberships) ? memberships.map((m) => m.groupDid) : [];
      page = await getCombinedWorkspaceHistory(did, groupDids, cursor, scope);
    } else {
      page = await getWorkspaceHistory(did, cursor);
    }
    return Response.json(page, { headers: PRIVATE_NO_STORE_HEADERS });
  } catch (err) {
    return apiUnavailable("[workspace-history] GET /api/workspace-history failed", err, {
      error: "WorkspaceHistoryUnavailable",
      context: { did },
    });
  }
}
