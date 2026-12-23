// Later pages of an account's followers / following (accounts or projects), or
// a project's followers, for "Load more". Public data, briefly CDN-cacheable.

import type { NextRequest } from "next/server";
import { cursorParam, isAtUri, isDid } from "@/lib/records/validate";
import { apiUnavailable, jsonError, PUBLIC_CACHE_HEADERS } from "@/server/http/api-response";
import {
  getProjectFollowers,
  listFollows,
  listProjectsFollowed,
} from "@/server/hypercerts/queries";

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const kind = params.get("kind");
  const cursor = cursorParam(params.get("cursor"));

  if (kind === "project-followers") {
    const entity = params.get("entity") ?? "";
    if (!isAtUri(entity) || !entity.includes("/org.hypercerts.collection/")) {
      return jsonError("InvalidEntity", 400);
    }
    try {
      const { items, cursor: nextCursor } = await getProjectFollowers(entity, cursor);
      return Response.json({ items, cursor: nextCursor }, { headers: PUBLIC_CACHE_HEADERS });
    } catch (err) {
      return apiUnavailable("[api/follows] GET project-followers failed", err, {
        context: { entity },
      });
    }
  }

  if (kind !== "followers" && kind !== "following" && kind !== "projects") {
    return jsonError("InvalidKind", 400);
  }

  const actor = params.get("actor") ?? "";
  if (!isDid(actor)) return jsonError("InvalidActor", 400);

  try {
    const page =
      kind === "projects"
        ? await listProjectsFollowed(actor, cursor)
        : await listFollows(actor, kind, cursor);
    return Response.json(page, { headers: PUBLIC_CACHE_HEADERS });
  } catch (err) {
    return apiUnavailable("[api/follows] GET /api/follows failed", err, {
      context: { actor, kind },
    });
  }
}
