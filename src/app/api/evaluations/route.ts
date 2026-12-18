import type { NextRequest } from "next/server";
import { apiUnavailable, jsonError, PUBLIC_CACHE_HEADERS } from "@/lib/api-response";
import { listActorEvaluations } from "@/lib/hypercerts/queries";
import { cursorParam, isDid } from "@/lib/validate";

// Later pages of an account's authored evaluations, for "Load more".
// Public data, briefly CDN-cacheable.
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const actor = params.get("actor") ?? "";
  if (!isDid(actor)) return jsonError("InvalidActor", 400);
  try {
    const page = await listActorEvaluations(actor, cursorParam(params.get("cursor")));
    return Response.json(page, { headers: PUBLIC_CACHE_HEADERS });
  } catch (err) {
    return apiUnavailable("[api/evaluations] GET /api/evaluations failed", err, {
      context: { actor },
    });
  }
}
