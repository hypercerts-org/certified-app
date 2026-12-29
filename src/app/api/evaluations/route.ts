// Later pages of an account's authored evaluations, for "Load more".
// Not CDN-cached: people's own writes change it.

import type { NextRequest } from "next/server";
import { isDid, parseCursorParam } from "@/lib/records/validate";
import {
  createErrorResponse,
  createUnavailableResponse,
  PRIVATE_NO_STORE_HEADERS,
} from "@/server/http/api-response";
import { getActorEvaluations } from "@/server/hypercerts/queries";

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const actor = params.get("actor") ?? "";
  if (!isDid(actor)) return createErrorResponse("InvalidActor", 400);
  try {
    const page = await getActorEvaluations(actor, parseCursorParam(params.get("cursor")));
    return Response.json(page, { headers: PRIVATE_NO_STORE_HEADERS });
  } catch (err) {
    return createUnavailableResponse("[api/evaluations] GET /api/evaluations failed", err, {
      context: { actor },
    });
  }
}
