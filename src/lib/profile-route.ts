import "server-only";

import type { Metadata, ResolvingMetadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { nameOf } from "@/lib/format";
import { getActor, hasPublishedRecords } from "@/lib/hypercerts/queries";
import type { ActorDetail } from "@/lib/hypercerts/views";
import { checkHandle } from "@/lib/identity";
import { actorSegment } from "@/lib/routes";
import { pageMetadata, parentOgImage } from "@/lib/seo";
import { softFail } from "@/lib/soft-fail";
import { isTestAccount } from "@/lib/test-accounts";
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
 * Whether search engines may index an account's pages: not a test account
 * (lib/test-accounts) or an unlisted organization, and something of its own
 * to show, a Certified profile, organization or location record or a record
 * it published. Any account on the network has a page here, and most that
 * followers and following lists link to are Bluesky accounts with nothing on
 * Certified. When the API can't tell (an error, a timeout), the page keeps
 * the default and is indexed.
 */
export async function indexableAccount(actor: ActorDetail): Promise<boolean> {
  if (isTestAccount(actor.did) || actor.unlisted) return false;
  if (actor.hasProfile || actor.isOrganization || actor.hasLocation) return true;
  return hasPublishedRecords(actor.did).catch(
    softFail(true, "[seo] published records check failed", { did: actor.did }),
  );
}

/**
 * Whether search engines may index a record's page (a project, activity or
 * badge): not one by a test account or an unlisted organization. When the
 * API can't tell, the page is indexed.
 */
export async function indexableRecord(authorDid: string): Promise<boolean> {
  if (isTestAccount(authorDid)) return false;
  const author = await getActor(authorDid).catch(
    softFail(null, "[seo] record author check failed", { did: authorDid }),
  );
  return !author?.unlisted;
}

/**
 * Page metadata for a profile sub-tab (`"{name}: {section}"`), using cached
 * `getActor` (never geocoding) with a canonical URL and social preview image.
 * Not indexed when the account isn't (`indexableAccount`), when `isEmpty`
 * says the tab shows nothing (from the cached counts the rail and tabs read;
 * a failed count keeps it indexed), or ever with `isEmpty: "never-index"`.
 */
export async function profileTabMetadata(
  params: Promise<{ actor: string }>,
  parent: ResolvingMetadata,
  section: string,
  subpath: string,
  isEmpty: ((did: string) => Promise<boolean>) | "never-index",
): Promise<Metadata> {
  const id = safeDecode((await params).actor);
  const actor = id ? await getActor(id) : null;
  if (!actor) return { title: "Not found", robots: { index: false } };
  const name = nameOf(actor);
  const slug = actor.handle ?? actor.did;
  const [indexable, empty] =
    isEmpty === "never-index"
      ? [false, true]
      : await Promise.all([
          indexableAccount(actor),
          isEmpty(actor.did).catch(
            softFail(false, "[seo] tab count failed", { did: actor.did, section }),
          ),
        ]);
  return pageMetadata({
    title: `${name}: ${section}`,
    description: `${section} for ${name} on Certified.`,
    path: `/${actorSegment(slug)}${subpath}`,
    type: "profile",
    image: await parentOgImage(parent),
    noIndex: !indexable || empty,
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
