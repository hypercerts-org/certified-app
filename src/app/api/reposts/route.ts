import { connection, type NextRequest } from "next/server";
import { getActingAs } from "@/lib/acting-as";
import { apiUnavailable, PRIVATE_NO_STORE_HEADERS, PUBLIC_CACHE_HEADERS } from "@/lib/api-response";
import { getActorRepostsForSubjects, getRepostCounts, listReposts } from "@/lib/hypercerts/queries";
import { cursorParam, isAtUri } from "@/lib/validate";

const MAX_SUBJECTS = 50;

/**
 * GET /api/reposts?subject=at://...&cursor=...
 *   Returns one page of actors who reposted `subject` (public cacheable).
 *
 * GET /api/reposts?subjects=at://...&subjects=at://...
 *   Returns batched repost counts and (when signed in) the acting account's
 *   repost URI for each requested subject AT-URI (private, no-store).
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
      const page = await listReposts(subject, cursor);
      return Response.json(page, { headers: PUBLIC_CACHE_HEADERS });
    } catch (err) {
      return apiUnavailable("[reposts] GET /api/reposts?subject failed", err, {
        error: "RepostsUnavailable",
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
      return Response.json({ actor, reposts: {} }, { headers: PRIVATE_NO_STORE_HEADERS });
    }

    const countsPromise = getRepostCounts(subjects);
    const actor = await getActingAs();
    const [counts, actorReposts] = await Promise.all([
      countsPromise,
      actor
        ? getActorRepostsForSubjects(actor, subjects)
        : Promise.resolve({} as Record<string, string | null>),
    ]);

    const reposts: Record<string, { count: number; repostUri: string | null }> = {};
    for (const subject of subjects) {
      reposts[subject] = {
        count: counts[subject] ?? 0,
        repostUri: actorReposts[subject] ?? null,
      };
    }

    return Response.json({ actor, reposts }, { headers: PRIVATE_NO_STORE_HEADERS });
  } catch (err) {
    return apiUnavailable("[reposts] GET /api/reposts failed", err, {
      error: "RepostsUnavailable",
      context: { count: subjects.length },
    });
  }
}
