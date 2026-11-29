import "server-only";

import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { getActor } from "@/lib/hypercerts/queries";
import { type ActorDetail, nameOf } from "@/lib/hypercerts/views";
import { checkHandle } from "@/lib/identity";
import { pageMetadata } from "@/lib/seo";

// Profiles live at their handle (`/hypercerts.org`), the address people share.
// The app's own links go there directly (account cards carry verified
// handles, see queries.ts). A DID in the URL, from a link elsewhere, moves to
// the handle; an account without a valid handle stays at its DID. A handle
// that doesn't point back to the account moves too (canonicalProfileBase).
//
// Checking a handle takes outside lookups (its DID document and its domain),
// up to a second for an account nobody has opened lately. A profile's pages
// don't wait for it: they need only the account (profileActor), and the
// layout moves the page once the check is done (ProfileAddress).

/** The profile's base path for links within it: the URL's handle, or the DID. */
export function profileBase(param: string): string {
  return `/${decodeURIComponent(param)}`;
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
  const id = decodeURIComponent((await params).actor);
  await connection();
  const actor = await getActor(id);
  if (!actor) notFound();
  return { actor, base: profileBase(id) };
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
  const actor = await getActor(decodeURIComponent((await params).actor));
  if (!actor) return { title: "Not found", robots: { index: false } };
  const name = nameOf(actor);
  const slug = actor.handle ?? actor.did;
  return pageMetadata({
    title: `${name}: ${section}`,
    description: `${section} for ${name} on Certified.`,
    path: subpath ? `/${encodeURIComponent(slug)}${subpath}` : undefined,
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
  const id = decodeURIComponent(param);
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
