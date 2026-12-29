// GET /api/workspace-history: later pages of a workspace's history
// ("Recent activity").

import { connection, type NextRequest } from "next/server";
import { isDid } from "@/lib/records/validate";
import { getUser } from "@/server/auth/dal";
import { getMemberships, mayPublishForAccount } from "@/server/groups/memberships";
import { jsonError, PRIVATE_NO_STORE_HEADERS } from "@/server/http/api-response";
import { checkFeedCursor, feedPageError } from "@/server/http/feed-page";
import { withinRateLimit } from "@/server/http/rate-limit";
import {
  getCombinedWorkspaceHistory,
  getWorkspaceHistory,
  type WorkspaceScope,
} from "@/server/hypercerts/queries";

const MAX_HISTORY_PAGES_PER_MINUTE = 30;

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

  const cursor = searchParams.get("cursor") ?? undefined;
  const rawScope = searchParams.get("scope");
  const scope: WorkspaceScope = rawScope === "groups" || rawScope === "personal" ? rawScope : "all";

  try {
    const user = await getUser();
    if (!user) return jsonError("Unauthorized", 401, PRIVATE_NO_STORE_HEADERS);
    if (!(await withinRateLimit(`workspace-history:${user.did}`, MAX_HISTORY_PAGES_PER_MINUTE))) {
      return jsonError("RateLimited", 429, PRIVATE_NO_STORE_HEADERS);
    }
    if (!(await mayPublishForAccount(did))) {
      return jsonError("Forbidden", 403, PRIVATE_NO_STORE_HEADERS);
    }
    const invalid = checkFeedCursor(cursor);
    if (invalid) return invalid;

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
    return feedPageError(err, "WorkspaceHistoryUnavailable", { did });
  }
}
