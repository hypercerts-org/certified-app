// Later pages of an account's followers / following (accounts or projects), or
// a project's followers, for "Load more". Not CDN-cached: people's own writes
// change it.

import type { NextRequest } from "next/server";
import { isAtUri, isDid, parseCursorParam } from "@/lib/records/validate";
import {
  createErrorResponse,
  createUnavailableResponse,
  PRIVATE_NO_STORE_HEADERS,
} from "@/server/http/api-response";
import { getFollowedProjects, getFollows, getProjectFollowers } from "@/server/hypercerts/queries";

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const kind = params.get("kind");
  const cursor = parseCursorParam(params.get("cursor"));

  if (kind === "project-followers") {
    const entity = params.get("entity") ?? "";
    if (!isAtUri(entity) || !entity.includes("/org.hypercerts.collection/")) {
      return createErrorResponse("InvalidEntity", 400);
    }
    try {
      const { items, cursor: nextCursor } = await getProjectFollowers(entity, cursor);
      return Response.json({ items, cursor: nextCursor }, { headers: PRIVATE_NO_STORE_HEADERS });
    } catch (err) {
      return createUnavailableResponse("[api/follows] GET project-followers failed", err, {
        context: { entity },
      });
    }
  }

  if (kind !== "followers" && kind !== "following" && kind !== "projects") {
    return createErrorResponse("InvalidKind", 400);
  }

  const actor = params.get("actor") ?? "";
  if (!isDid(actor)) return createErrorResponse("InvalidActor", 400);

  try {
    const page =
      kind === "projects"
        ? await getFollowedProjects(actor, cursor)
        : await getFollows(actor, kind, cursor);
    return Response.json(page, { headers: PRIVATE_NO_STORE_HEADERS });
  } catch (err) {
    return createUnavailableResponse("[api/follows] GET /api/follows failed", err, {
      context: { actor, kind },
    });
  }
}
