// Later pages of Explore's lists, for "Load more". Public data, so the CDN may
// cache each page briefly.

import type { NextRequest } from "next/server";
import { cursorParam } from "@/lib/records/validate";
import { apiUnavailable, jsonError, PUBLIC_CACHE_HEADERS } from "@/server/http/api-response";
import { exploreFrom, explorePage } from "@/server/hypercerts/queries/explore-page";

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const kind = params.get("kind");
  if (kind !== "projects" && kind !== "accounts") {
    return jsonError("InvalidKind", 400);
  }
  try {
    const state = exploreFrom(Object.fromEntries(params));
    const page = await explorePage(kind, state, cursorParam(params.get("cursor")));
    return Response.json(page, { headers: PUBLIC_CACHE_HEADERS });
  } catch (err) {
    return apiUnavailable("[api/explore] GET /api/explore failed", err, { context: { kind } });
  }
}
