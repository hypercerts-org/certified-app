// GET /api/workspace-trail: later pages of a workspace's private activity
// trail.

import { connection, type NextRequest } from "next/server";
import { isDid } from "@/lib/records/validate";
import { getUser } from "@/server/auth/dal";
import { getMemberships, mayPublishForAccount } from "@/server/groups/memberships";
import { apiUnavailable, jsonError, PRIVATE_NO_STORE_HEADERS } from "@/server/http/api-response";
import {
  getCombinedWorkspaceTrail,
  getWorkspaceTrail,
  type WorkspaceTrailScope,
} from "@/server/hypercerts/queries";

const MAX_TRAIL_CURSOR = 16_384;

/**
 * GET /api/workspace-trail?did=<did>&cursor=...
 *
 * Returns one page of an account's workspace activity trail for "Load more".
 * On a user's personal workspace (`did === user.did`), includes activity from
 * the groups they belong to. Private to the signed-in account (or group members).
 */
export async function GET(request: NextRequest) {
  await connection();
  const { searchParams } = request.nextUrl;
  const did = searchParams.get("did")?.trim() ?? "";
  if (!isDid(did)) return jsonError("InvalidDid", 400, PRIVATE_NO_STORE_HEADERS);

  const rawCursor = searchParams.get("cursor");
  const cursor = rawCursor && rawCursor.length <= MAX_TRAIL_CURSOR ? rawCursor : undefined;
  const rawScope = searchParams.get("scope");
  const scope: WorkspaceTrailScope =
    rawScope === "groups" || rawScope === "personal" ? rawScope : "all";

  try {
    const user = await getUser();
    if (!user) return jsonError("Unauthorized", 401, PRIVATE_NO_STORE_HEADERS);
    if (!(await mayPublishForAccount(did))) {
      return jsonError("Forbidden", 403, PRIVATE_NO_STORE_HEADERS);
    }

    let page: Awaited<ReturnType<typeof getWorkspaceTrail>>;
    if (did === user.did && scope !== "personal") {
      const memberships = await getMemberships();
      if (memberships === "expired") {
        return Response.json(
          { error: "SessionExpired" },
          { status: 401, headers: PRIVATE_NO_STORE_HEADERS },
        );
      }
      const groupDids = Array.isArray(memberships) ? memberships.map((m) => m.groupDid) : [];
      page = await getCombinedWorkspaceTrail(did, groupDids, cursor, scope);
    } else {
      page = await getWorkspaceTrail(did, cursor);
    }
    return Response.json(page, { headers: PRIVATE_NO_STORE_HEADERS });
  } catch (err) {
    return apiUnavailable("[workspace-trail] GET /api/workspace-trail failed", err, {
      error: "WorkspaceTrailUnavailable",
      context: { did },
    });
  }
}
