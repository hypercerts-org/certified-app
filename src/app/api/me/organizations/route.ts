// The signed-in user's organizations, for the account menu's "Act as" list:
// the memberships for display (memberships.ts: Valkey, no OAuth restore on a
// hit), with names and avatars from the index.

import { connection } from "next/server";
import { getMemberships } from "@/server/groups/memberships";
import { getOrganizations } from "@/server/groups/organizations";
import {
  createErrorResponse,
  createUnavailableResponse,
  PRIVATE_NO_STORE_HEADERS,
} from "@/server/http/api-response";

export async function GET() {
  // Per user: never prerendered.
  await connection();
  try {
    const memberships = await getMemberships();
    if (memberships === null || memberships === "expired") {
      return createErrorResponse("SignedOut", 401, PRIVATE_NO_STORE_HEADERS);
    }
    return Response.json(
      { organizations: await getOrganizations(memberships) },
      { headers: PRIVATE_NO_STORE_HEADERS },
    );
  } catch (err) {
    return createUnavailableResponse("[cgs] organizations failed", err);
  }
}
