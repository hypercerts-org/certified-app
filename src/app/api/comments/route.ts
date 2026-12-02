import { connection, type NextRequest } from "next/server";
import { getActingAs } from "@/lib/acting-as";
import { apiUnavailable, PRIVATE_NO_STORE_HEADERS, PUBLIC_CACHE_HEADERS } from "@/lib/api-response";
import { getCommentCounts, listComments } from "@/lib/hypercerts/queries";
import { cursorParam, isAtUri } from "@/lib/validate";

const MAX_SUBJECTS = 50;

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
    const raw = searchParams.getAll("subjects");
    const subjects = [...new Set(raw.flatMap((v) => v.split(",")).map((s) => s.trim()))]
      .filter((s) => isAtUri(s))
      .slice(0, MAX_SUBJECTS)
      .sort();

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
      return apiUnavailable("[comments] GET /api/comments?counts=1 failed", err, {
        error: "CommentsUnavailable",
        context: { count: subjects.length },
      });
    }
  }

  const subject = searchParams.get("subject")?.trim() ?? "";
  if (!isAtUri(subject)) {
    return Response.json({ error: "InvalidSubject" }, { status: 400 });
  }
  const cursor = cursorParam(searchParams.get("cursor"));

  try {
    const page = await listComments(subject, cursor);
    return Response.json(page, { headers: PUBLIC_CACHE_HEADERS });
  } catch (err) {
    return apiUnavailable("[comments] GET /api/comments failed", err, {
      error: "CommentsUnavailable",
      context: { subject },
    });
  }
}
