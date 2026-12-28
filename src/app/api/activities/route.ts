// Later pages of a project's activities, for "Load more".
// Public data, so the CDN may cache each page briefly.

import type { NextRequest } from "next/server";
import { cursorParam, isAtUri } from "@/lib/records/validate";
import { apiUnavailable, jsonError, PUBLIC_CACHE_HEADERS } from "@/server/http/api-response";
import { listProjectActivitiesPage } from "@/server/hypercerts/queries";

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const cursor = cursorParam(params.get("cursor"));
  const project = params.get("project");
  if (project === null || !isAtUri(project)) return jsonError("InvalidProject", 400);

  try {
    return Response.json(await listProjectActivitiesPage({ project, cursor }), {
      headers: PUBLIC_CACHE_HEADERS,
    });
  } catch (err) {
    return apiUnavailable("[api/activities] GET /api/activities failed", err, {
      context: { project },
    });
  }
}
