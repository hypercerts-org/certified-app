import { connection, type NextRequest } from "next/server";
import { apiUnavailable, PRIVATE_NO_STORE_HEADERS } from "@/lib/api-response";
import { getUser } from "@/lib/auth/dal";
import { getWorkspaceTrail } from "@/lib/hypercerts/queries";
import { mayPublishForAccount } from "@/lib/memberships";
import { isDid } from "@/lib/validate";

const MAX_TRAIL_CURSOR = 2048;

/**
 * GET /api/workspace-trail?did=<did>&cursor=...
 *
 * Returns one page of an account's personal workspace activity trail for
 * "Load more". Private to the signed-in account (or members of that group).
 */
export async function GET(request: NextRequest) {
  await connection();
  const { searchParams } = request.nextUrl;
  const did = searchParams.get("did")?.trim() ?? "";
  if (!isDid(did)) {
    return Response.json(
      { error: "InvalidDid" },
      { status: 400, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }

  const rawCursor = searchParams.get("cursor");
  const cursor = rawCursor && rawCursor.length <= MAX_TRAIL_CURSOR ? rawCursor : undefined;

  try {
    const user = await getUser();
    if (!user) {
      return Response.json(
        { error: "Unauthorized" },
        { status: 401, headers: PRIVATE_NO_STORE_HEADERS },
      );
    }
    if (!(await mayPublishForAccount(did))) {
      return Response.json(
        { error: "Forbidden" },
        { status: 403, headers: PRIVATE_NO_STORE_HEADERS },
      );
    }

    const page = await getWorkspaceTrail(did, cursor);
    return Response.json(page, { headers: PRIVATE_NO_STORE_HEADERS });
  } catch (err) {
    return apiUnavailable("[workspace-trail] GET /api/workspace-trail failed", err, {
      error: "WorkspaceTrailUnavailable",
      context: { did },
    });
  }
}
