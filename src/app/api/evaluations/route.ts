// Later pages of an account's authored evaluations, for "Load more".
// Public data, briefly CDN-cacheable.

import type { NextRequest } from "next/server";
import { isDid, parseCursorParam } from "@/lib/records/validate";
import {
  createErrorResponse,
  createUnavailableResponse,
  PUBLIC_CACHE_HEADERS,
} from "@/server/http/api-response";
import { getActorEvaluations } from "@/server/hypercerts/queries";

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const actor = params.get("actor") ?? "";
  if (!isDid(actor)) return createErrorResponse("InvalidActor", 400);
  try {
    const page = await getActorEvaluations(actor, parseCursorParam(params.get("cursor")));
    return Response.json(page, { headers: PUBLIC_CACHE_HEADERS });
  } catch (err) {
    return createUnavailableResponse("[api/evaluations] GET /api/evaluations failed", err, {
      context: { actor },
    });
  }
}
