import "server-only";

import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { nameOf } from "@/lib/format";
import { getActor } from "@/lib/hypercerts/queries";
import type { ActorDetail } from "@/lib/hypercerts/views";
import { checkHandle } from "@/lib/identity";
import { actorSegment } from "@/lib/routes";
import { pageMetadata } from "@/lib/seo";
import { safeDecode, safeDecodePathname } from "@/lib/validate";

/** The profile's base path for links within it: the URL's handle, or the DID. */
export function profileBase(param: string): string {
  return `/${safeDecodePathname(param)}`;
}

/**
 * The account a profile tab shows, as the API has it (getActor: without
 * its handle and place), or a 404. A tab's content (lists, the timeline,
 * handle checks) renders on each visit, not in the profile's cached page,
 * so that page stays quick to prerender (see the profile layout).
 */
export async function profileActor(
  params: Promise<{ actor: string }>,
): Promise<{ actor: ActorDetail; base: string }> {
  const id = safeDecode((await params).actor);
  if (!id) notFound();
  await connection();
  const actor = await getActor(id);
  if (!actor) notFound();
  return { actor, base: `/${id}` };
}

/**
 * Page metadata for a profile sub-tab (`"{name}: {section}"`), using cached
 * `getActor` (never geocoding) with a canonical URL and social preview image.
 */
export async function profileTabMetadata(
  params: Promise<{ actor: string }>,
  section: string,
  subpath?: string,
): Promise<Metadata> {
  const id = safeDecode((await params).actor);
  const actor = id ? await getActor(id) : null;
  if (!actor) return { title: "Not found", robots: { index: false } };
  const name = nameOf(actor);
  const slug = actor.handle ?? actor.did;
  return pageMetadata({
    title: `${name}: ${section}`,
    description: `${section} for ${name} on Certified.`,
    path: subpath ? `/${actorSegment(slug)}${subpath}` : undefined,
    image: actor.bannerUrl ?? actor.avatarFullUrl,
    card: actor.bannerUrl
      ? "summary_large_image"
      : actor.avatarFullUrl
        ? "summary"
        : "summary_large_image",
    type: "profile",
  });
}

/**
 * Where the profile at URL segment `param` belongs, when that isn't where it
 * is: its verified handle for a DID or a handle that isn't (or isn't any
 * longer) the account's, its DID when it has no valid handle. Null when the
 * address is right, or there is no such account (the page says so).
 */
export async function canonicalProfileBase(param: string): Promise<string | null> {
  const id = safeDecode(param);
  if (!id) return null;
  const actor = await getActor(id);
  if (!actor) return null;
  // A check that failed or timed out says nothing: the page stays where it is.
  const handle = await checkHandle(actor.did).catch(() => undefined);
  if (handle === undefined) return null;
  if (id.startsWith("did:")) return handle ? `/${handle}` : null;
  // The API resolves a handle one way only: anyone can point their domain
  // at someone else's DID. A profile stays only at a handle verified both
  // ways (or its DID), never at the borrowed name.
  return handle === id.toLowerCase() ? null : `/${handle ?? actor.did}`;
}
