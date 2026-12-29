// GET /api/network-graph: the graph's optional participation badges.

import type { NextRequest } from "next/server";
import {
  createErrorResponse,
  createUnavailableResponse,
  PUBLIC_CACHE_HEADERS,
} from "@/server/http/api-response";
import { getNetworkGraphKindData } from "@/server/hypercerts/queries";

/** Loads the optional `participation` badge kind for `/graph`. */
export async function GET(request: NextRequest) {
  const kind = request.nextUrl.searchParams.get("kind");
  if (kind !== "participation") {
    return createErrorResponse("InvalidKind", 400);
  }
  try {
    const slice = await getNetworkGraphKindData(kind);
    return Response.json(slice, { headers: PUBLIC_CACHE_HEADERS });
  } catch (err) {
    return createUnavailableResponse("api/network-graph", err, { context: { kind } });
  }
}
