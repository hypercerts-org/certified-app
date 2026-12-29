// GET /api/reactions: who liked or reposted a record, or the counts for many
// records.

import { connection, type NextRequest } from "next/server";
import { isReactionKind } from "@/lib/records/reactions";
import { isAtUri, parseCursorParam, parseSubjectsParam } from "@/lib/records/validate";
import { getActingAs } from "@/server/auth/acting-as";
import {
  createErrorResponse,
  createUnavailableResponse,
  PRIVATE_NO_STORE_HEADERS,
  PUBLIC_CACHE_HEADERS,
} from "@/server/http/api-response";
import { getReactions, getReactors } from "@/server/hypercerts/queries";

/**
 * GET /api/reactions?subject=at://...&kind=like|repost&cursor=...
 *   Returns one page of accounts that liked or reposted `subject` (public cacheable).
 *
 * GET /api/reactions?subjects=at://...&subjects=at://...
 *   Returns like and repost counts and (when signed in) the acting account's
 *   own like and repost URIs for each requested subject AT-URI (private, no-store).
 */
export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;

  if (searchParams.has("subject")) {
    const subject = searchParams.get("subject")?.trim() ?? "";
    if (!isAtUri(subject)) return createErrorResponse("InvalidSubject", 400);
    const kind = searchParams.get("kind");
    if (!isReactionKind(kind)) return createErrorResponse("InvalidKind", 400);
    const cursor = parseCursorParam(searchParams.get("cursor"));
    try {
      const page = await getReactors(subject, kind, cursor);
      return Response.json(page, { headers: PUBLIC_CACHE_HEADERS });
    } catch (err) {
      return createUnavailableResponse("[reactions] GET /api/reactions?subject failed", err, {
        error: "ReactionsUnavailable",
        context: { subject, kind },
      });
    }
  }

  await connection();
  const subjects = parseSubjectsParam(searchParams);
  try {
    const actorPromise = getActingAs();
    const [actor, reactions] = await Promise.all([
      actorPromise,
      getReactions(subjects, actorPromise),
    ]);
    return Response.json({ actor, reactions }, { headers: PRIVATE_NO_STORE_HEADERS });
  } catch (err) {
    return createUnavailableResponse("[reactions] GET /api/reactions failed", err, {
      error: "ReactionsUnavailable",
      context: { count: subjects.length },
    });
  }
}
