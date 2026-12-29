// What every profile page shares: the account from the URL, its metadata, and
// whether to index it.

import "server-only";

import type { Metadata, ResolvingMetadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { getActorName } from "@/lib/format";
import { getActorSegment } from "@/lib/navigation/routes";
import type { Did } from "@/lib/records/identifiers";
import { decodeOrNull } from "@/lib/records/validate";
import { getActor, hasPublishedRecords } from "@/server/hypercerts/queries";
import { isTestAccount } from "@/server/hypercerts/test-accounts";
import type { ActorDetail } from "@/server/hypercerts/views";
import { buildPageMetadata, getParentOgImage } from "@/server/seo/metadata";
import { createFallbackHandler } from "@/server/telemetry/soft-fail";

/** An account and its pages' base address (its handle or DID, as written in the URL). */
export type Profile = { actor: ActorDetail; base: string };

/** The account a profile's address names, or null. */
export async function getProfileByRoute(segments: { actor: string }): Promise<Profile | null> {
  const id = decodeOrNull(segments.actor);
  const actor = id ? await getActor(id) : null;
  return actor ? { actor, base: `/${id}` } : null;
}

/**
 * The account for a profile tab's page, or the 404 page when there is none. A
 * tab's content (lists, the timeline) renders on each visit, not in the
 * profile's cached page, so that page stays quick to prerender (see the
 * profile layout).
 */
export async function loadProfileTab(params: Promise<{ actor: string }>): Promise<Profile> {
  await connection();
  const profile = await getProfileByRoute(await params);
  if (!profile) notFound();
  return profile;
}

/**
 * Whether search engines may index an account's pages: not a test account
 * (server/hypercerts/test-accounts) or an unlisted organization, and something of its own
 * to show, a Certified profile, organization or location record or a record
 * it published. Any account on the network has a page here, and most that
 * followers and following lists link to are Bluesky accounts with nothing on
 * Certified. When the API can't tell (an error, a timeout), the page keeps
 * the default and is indexed.
 */
export async function isAccountIndexable(actor: ActorDetail): Promise<boolean> {
  if (isTestAccount(actor.did) || actor.unlisted) return false;
  if (actor.hasProfile || actor.isOrganization || actor.hasLocation) return true;
  return hasPublishedRecords(actor.did).catch(
    createFallbackHandler(true, "[seo] published records check failed", { did: actor.did }),
  );
}

/**
 * Whether search engines may index a record's page (a project, activity or
 * badge): not one by a test account or an unlisted organization. When the
 * API can't tell, the page is indexed.
 */
export async function isRecordIndexable(authorDid: Did): Promise<boolean> {
  if (isTestAccount(authorDid)) return false;
  const author = await getActor(authorDid).catch(
    createFallbackHandler(null, "[seo] record author check failed", { did: authorDid }),
  );
  return !author?.unlisted;
}

/**
 * Page metadata for a profile sub-tab (`"{name}: {section}"`), using cached
 * `getActor` (never geocoding) with a canonical URL and social preview image.
 * Not indexed when the account isn't (`isAccountIndexable`), when `isEmpty`
 * says the tab shows nothing (from the cached counts the rail and tabs read;
 * a failed count keeps it indexed), or ever with `isEmpty: "never-index"`.
 */
export async function buildProfileTabMetadata(
  params: Promise<{ actor: string }>,
  parent: ResolvingMetadata,
  section: string,
  subpath: string,
  isEmpty: ((did: Did) => Promise<boolean>) | "never-index",
): Promise<Metadata> {
  const profile = await getProfileByRoute(await params);
  if (!profile) notFound();
  const { actor } = profile;
  const name = getActorName(actor);
  const slug = actor.handle ?? actor.did;
  const [indexable, empty] =
    isEmpty === "never-index"
      ? [false, true]
      : await Promise.all([
          isAccountIndexable(actor),
          isEmpty(actor.did).catch(
            createFallbackHandler(false, "[seo] tab count failed", { did: actor.did, section }),
          ),
        ]);
  return buildPageMetadata({
    title: `${name}: ${section}`,
    description: `${section} for ${name} on Certified.`,
    path: `/${getActorSegment(slug)}${subpath}`,
    type: "profile",
    image: await getParentOgImage(parent),
    noIndex: !indexable || empty,
  });
}
