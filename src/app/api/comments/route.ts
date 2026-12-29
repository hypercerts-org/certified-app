// GET /api/comments: a record's comments, or comment counts for many records.

import { connection, type NextRequest } from "next/server";
import { isAtUri, parseCursorParam, parseSubjectsParam } from "@/lib/records/validate";
import { getActingAs } from "@/server/auth/acting-as";
import {
  createErrorResponse,
  createUnavailableResponse,
  PRIVATE_NO_STORE_HEADERS,
  PUBLIC_CACHE_HEADERS,
} from "@/server/http/api-response";
import { getCommentCounts, getComments } from "@/server/hypercerts/queries";

/**
 * GET /api/comments?counts=1&subjects=at://...
 *   Returns batched comment counts + current acting-as DID (private, no-store).
 *
 * GET /api/comments?subject=at://...&cursor=...
 *   Returns one page of comments for a single subject (public cacheable).
 */
export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;

  if (searchParams.get("counts") === "1") {
    await connection();
    const subjects = parseSubjectsParam(searchParams);

    try {
      if (subjects.length === 0) {
        const actor = await getActingAs();
        return Response.json({ actor, counts: {} }, { headers: PRIVATE_NO_STORE_HEADERS });
      }
      const [actor, countsMap] = await Promise.all([getActingAs(), getCommentCounts(subjects)]);
      const counts: Record<string, number> = {};
      for (const subject of subjects) {
        counts[subject] = countsMap[subject] ?? 0;
      }
      return Response.json({ actor, counts }, { headers: PRIVATE_NO_STORE_HEADERS });
    } catch (err) {
      return createUnavailableResponse("[comments] GET /api/comments?counts=1 failed", err, {
        error: "CommentsUnavailable",
        context: { count: subjects.length },
      });
    }
  }

  const subject = searchParams.get("subject")?.trim() ?? "";
  if (!isAtUri(subject)) return createErrorResponse("InvalidSubject", 400);
  const cursor = parseCursorParam(searchParams.get("cursor"));

  try {
    const page = await getComments(subject, cursor);
    return Response.json(page, { headers: PUBLIC_CACHE_HEADERS });
  } catch (err) {
    return createUnavailableResponse("[comments] GET /api/comments failed", err, {
      error: "CommentsUnavailable",
      context: { subject },
    });
  }
}
