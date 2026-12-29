// Later pages of a project's activities, for "Load more".
// Not CDN-cached: people's own writes change it.

import type { NextRequest } from "next/server";
import { isAtUri, parseCursorParam } from "@/lib/records/validate";
import {
  createErrorResponse,
  createUnavailableResponse,
  PRIVATE_NO_STORE_HEADERS,
} from "@/server/http/api-response";
import { getProjectActivities } from "@/server/hypercerts/queries";

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const cursor = parseCursorParam(params.get("cursor"));
  const project = params.get("project");
  if (project === null || !isAtUri(project)) return createErrorResponse("InvalidProject", 400);

  try {
    return Response.json(await getProjectActivities({ project, cursor }), {
      headers: PRIVATE_NO_STORE_HEADERS,
    });
  } catch (err) {
    return createUnavailableResponse("[api/activities] GET /api/activities failed", err, {
      context: { project },
    });
  }
}
