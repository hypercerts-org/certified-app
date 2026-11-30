import type { NextRequest } from "next/server";
import { apiUnavailable, PUBLIC_CACHE_HEADERS } from "@/lib/api-response";
import { getProjectFollowers, listFollows, listProjectsFollowed } from "@/lib/hypercerts/queries";
import { cursorParam, isAtUri, isDid } from "@/lib/validate";

// Later pages of an account's followers / following (accounts or projects), or
// a project's followers, for "Load more". Public data, briefly CDN-cacheable.
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const kind = params.get("kind");
  const cursor = cursorParam(params.get("cursor"));

  if (kind === "project-followers") {
    const entity = params.get("entity") ?? "";
    if (!isAtUri(entity) || !entity.includes("/org.hypercerts.collection/")) {
      return Response.json({ error: "InvalidEntity" }, { status: 400 });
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
    return Response.json({ error: "InvalidKind" }, { status: 400 });
  }

  const actor = params.get("actor") ?? "";
  if (!isDid(actor)) {
    return Response.json({ error: "InvalidActor" }, { status: 400 });
  }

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
