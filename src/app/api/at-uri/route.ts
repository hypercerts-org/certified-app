import { unstable_rethrow } from "next/navigation";
import { connection, type NextRequest, NextResponse } from "next/server";
import { atUriDestination, parseAtUriPath } from "@/lib/at-uri";
import { getList } from "@/lib/hypercerts/queries";
import { getDid, getHandle } from "@/lib/identity";
import { logError } from "@/lib/log";

/**
 * Internal target for `src/proxy.ts` rewrites of `/at://...` (and `/at:/...`)
 * URLs. Resolves the author's verified handle (falling back to the DID) and
 * disambiguates `org.hypercerts.collection` records between projects and lists,
 * returning a real HTTP 307 redirect straight to the canonical Certified URL.
 */
export async function GET(request: NextRequest) {
  await connection();
  // Next.js rewrites from `src/proxy.ts` preserve the original pathname on
  // `request.nextUrl` (dropping rewrite-only searchParams in dev/prod), while
  // direct calls to `/api/at-uri?path=...` pass the AT-URI via `path`.
  const raw =
    request.nextUrl.pathname === "/api/at-uri"
      ? (request.nextUrl.searchParams.get("path") ?? "")
      : request.nextUrl.pathname;
  const parsed = parseAtUriPath(raw);
  if (!parsed) {
    return new NextResponse("Not found", { status: 404 });
  }

  let did: string | null = parsed.authorityKind === "did" ? parsed.authority : null;
  let actorSlug: string = parsed.authority;

  if (parsed.authorityKind === "did") {
    const handle = await getHandle(parsed.authority);
    if (handle) actorSlug = handle;
  } else {
    did = await getDid(parsed.authority);
    if (did) {
      const verified = await getHandle(did);
      if (verified) actorSlug = verified;
    }
  }

  let collectionKind: "project" | "list" = "project";
  if (parsed.kind === "collection" && did) {
    const list = await getList(did, parsed.rkey).catch((err) => {
      unstable_rethrow(err);
      logError("[at-uri] list check failed", err, { did, rkey: parsed.rkey });
      return null;
    });
    if (list) collectionKind = "list";
  }

  const dest = atUriDestination(parsed, actorSlug, collectionKind);
  // Relative Location avoids leaking an internal bind host (e.g. 0.0.0.0) behind
  // reverse proxies or dev `-H 0.0.0.0` while sending a real HTTP 307.
  return new NextResponse(null, { status: 307, headers: { Location: dest } });
}
