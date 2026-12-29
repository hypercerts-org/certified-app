// Later pages of a project's activities, for "Load more".
// Public data, so the CDN may cache each page briefly.

import type { NextRequest } from "next/server";
import { isAtUri, parseCursorParam } from "@/lib/records/validate";
import {
  createErrorResponse,
  createUnavailableResponse,
  PUBLIC_CACHE_HEADERS,
} from "@/server/http/api-response";
import { getProjectActivities } from "@/server/hypercerts/queries";

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const cursor = parseCursorParam(params.get("cursor"));
  const project = params.get("project");
  if (project === null || !isAtUri(project)) return createErrorResponse("InvalidProject", 400);

  try {
    return Response.json(await getProjectActivities({ project, cursor }), {
      headers: PUBLIC_CACHE_HEADERS,
    });
  } catch (err) {
    return createUnavailableResponse("[api/activities] GET /api/activities failed", err, {
      context: { project },
    });
  }
}
