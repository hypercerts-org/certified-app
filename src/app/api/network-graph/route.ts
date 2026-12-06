import { NextResponse } from "next/server";
import { apiUnavailable, PUBLIC_CACHE_HEADERS } from "@/lib/api-response";
import { getNetworkGraphKindData } from "@/lib/hypercerts/queries";

const ON_DEMAND_KINDS = new Set(["participation", "certification"] as const);

/** Loads an optional high-volume badge kind (`participation` or `certification`) for `/graph`. */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const kind = searchParams.get("kind");
  if (!kind || !ON_DEMAND_KINDS.has(kind as "participation" | "certification")) {
    return NextResponse.json(
      { error: "InvalidKind", message: "kind must be 'participation' or 'certification'" },
      { status: 400 },
    );
  }
  try {
    const slice = await getNetworkGraphKindData(kind as "participation" | "certification");
    return NextResponse.json(slice, { headers: PUBLIC_CACHE_HEADERS });
  } catch (err) {
    return apiUnavailable("api/network-graph", err, { context: { kind } });
  }
}
