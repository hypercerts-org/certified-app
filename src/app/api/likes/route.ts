import { connection, type NextRequest } from "next/server";
import { getActingAs } from "@/lib/acting-as";
import { apiUnavailable, PRIVATE_NO_STORE_HEADERS, PUBLIC_CACHE_HEADERS } from "@/lib/api-response";
import { getActorLikesForSubjects, getLikeCounts, listLikes } from "@/lib/hypercerts/queries";
import { cursorParam, isAtUri } from "@/lib/validate";

const MAX_SUBJECTS = 50;

/**
 * GET /api/likes?subject=at://...&cursor=...
 *   Returns one page of actors who liked `subject` (public cacheable).
 *
 * GET /api/likes?subjects=at://...&subjects=at://...
 *   Returns batched like counts and (when signed in) the acting account's like
 *   URI for each requested subject AT-URI (private, no-store).
 */
export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;

  if (searchParams.has("subject")) {
    const subject = searchParams.get("subject")?.trim() ?? "";
    if (!isAtUri(subject)) {
      return Response.json({ error: "InvalidSubject" }, { status: 400 });
    }
    const cursor = cursorParam(searchParams.get("cursor"));
    try {
      const page = await listLikes(subject, cursor);
      return Response.json(page, { headers: PUBLIC_CACHE_HEADERS });
    } catch (err) {
      return apiUnavailable("[likes] GET /api/likes?subject failed", err, {
        error: "LikesUnavailable",
        context: { subject },
      });
    }
  }

  await connection();
  const raw = searchParams.getAll("subjects");
  const subjects = [...new Set(raw.flatMap((v) => v.split(",")).map((s) => s.trim()))]
    .filter((s) => isAtUri(s))
    .slice(0, MAX_SUBJECTS)
    .sort();

  try {
    if (subjects.length === 0) {
      const actor = await getActingAs();
      return Response.json({ actor, likes: {} }, { headers: PRIVATE_NO_STORE_HEADERS });
    }

    const countsPromise = getLikeCounts(subjects);
    const actor = await getActingAs();
    const [counts, actorLikes] = await Promise.all([
      countsPromise,
      actor
        ? getActorLikesForSubjects(actor, subjects)
        : Promise.resolve({} as Record<string, string | null>),
    ]);

    const likes: Record<string, { count: number; likeUri: string | null }> = {};
    for (const subject of subjects) {
      likes[subject] = {
        count: counts[subject] ?? 0,
        likeUri: actorLikes[subject] ?? null,
      };
    }

    return Response.json({ actor, likes }, { headers: PRIVATE_NO_STORE_HEADERS });
  } catch (err) {
    return apiUnavailable("[likes] GET /api/likes failed", err, {
      error: "LikesUnavailable",
      context: { count: subjects.length },
    });
  }
}
