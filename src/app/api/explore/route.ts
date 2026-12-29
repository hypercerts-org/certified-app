// Later pages of Explore's lists, for "Load more". Public data, so the CDN may
// cache each page briefly.

import type { NextRequest } from "next/server";
import { parseCursorParam } from "@/lib/records/validate";
import {
  createErrorResponse,
  createUnavailableResponse,
  PUBLIC_CACHE_HEADERS,
} from "@/server/http/api-response";
import { getExplorePage, parseExploreState } from "@/server/hypercerts/queries/explore-page";

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const kind = params.get("kind");
  if (kind !== "projects" && kind !== "accounts") {
    return createErrorResponse("InvalidKind", 400);
  }
  try {
    const state = parseExploreState(Object.fromEntries(params));
    const page = await getExplorePage(kind, state, parseCursorParam(params.get("cursor")));
    return Response.json(page, { headers: PUBLIC_CACHE_HEADERS });
  } catch (err) {
    return createUnavailableResponse("[api/explore] GET /api/explore failed", err, {
      context: { kind },
    });
  }
}
