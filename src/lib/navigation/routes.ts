// Pure URL builders and workspace path matchers, shared by Server Actions,
// server code and UI components.

import { getCollectionFromUri, getDidFromUri, getRkeyFromUri } from "@/lib/records/at-uri";
import type { AtUri, Did } from "@/lib/records/identifiers";

/** Path segment for an actor: DIDs keep their colons (RFC 3986 pchar); handles are encoded. */

export function getActorSegment(slug: string): string {
  return slug.startsWith("did:") ? slug : encodeURIComponent(slug);
}

/**
 * An account's profile: at its handle when known (the address people share),
 * otherwise at its DID, which redirects to the handle.
 */
export function getActorHref(actor: string | { did: Did; handle: string | null }) {
  if (typeof actor === "string") return `/${actor}`;
  return `/${actor.handle ?? actor.did}`;
}

/** An account's workspace. */
export function getWorkspaceHref(did: Did) {
  return `/${did}/workspace`;
}

/** An organization's settings page (its members may open it). */
export function getGroupSettingsHref(did: Did) {
  return `/${did}/settings`;
}

/** `/workspace`, and any account's workspace or profile editor; group 1 is the DID. */
export const WORKSPACE_PATH = /^\/(?:workspace|(did:[^/]+)\/(?:workspace|edit))(?:\/|$)/;

/** The section of a workspace a path is in ("/projects"), or "" for the Overview. */
export function getWorkspaceSection(pathname: string): string {
  return pathname.match(/^\/did:[^/]+\/workspace(\/[^/]+)/)?.[1] ?? "";
}

/**
 * A workspace view (Overview, Projects) in an account scope: `?scope=` holds
 * "groups" or "personal", and All is left out (see useWorkspaceScope).
 */
export function withScope(path: string, scope: "all" | "groups" | "personal"): string {
  return scope === "all" ? path : `${path}?scope=${scope}`;
}

/** Personal settings (`/settings/...`) or group settings (`/{actor}/settings/...`). */
export const SETTINGS_PATH = /^\/(?:[^/]+\/)?settings(?:\/|$)/;

/** The section of settings a path is in ("/appearance"), or "" for Account. */
export function getSettingsSection(pathname: string): string {
  return pathname.match(/^\/(?:[^/]+\/)?settings(\/[^/]+)/)?.[1] ?? "";
}

/**
 * Pages only their own account sees, at a DID or a handle: group 1 or 2 is the
 * area, group 3 the section in it. Analytics leaves out whose page it was.
 */
export const PRIVATE_PATH =
  /^\/(?:(?:[^/]+\/)?(workspace|settings|edit)|(oauth|sign-in))(\/[^/]+)?(?:\/|$)/i;

/** A project's page: /{author}/project/{rkey}. */
export function getProjectHref(project: { authorDid: Did; rkey: string }) {
  return `/${project.authorDid}/project/${project.rkey}`;
}

/** An activity's page: /{author}/activity/{rkey}. */
export function getActivityHref(uri: AtUri) {
  const [, , did, , rkey] = uri.split("/");
  return `/${did}/activity/${rkey}`;
}

/** A badge's page, under the account that defined it: /{issuer}/badge/{rkey}. */
export function getBadgeHref(badge: { ownerDid: Did; rkey: string }) {
  return `/${badge.ownerDid}/badge/${badge.rkey}`;
}

/** A funding receipt's page, under the account that recorded it: /{recorder}/receipt/{rkey}. */
export function getReceiptHref(receipt: string | { recorderDid: Did; rkey: string }) {
  if (typeof receipt === "string") {
    const [, , did, , rkey] = receipt.split("/");
    return `/${did}/receipt/${rkey}`;
  }
  return `/${receipt.recorderDid}/receipt/${receipt.rkey}`;
}

/** Dedicated page to post a new update for `subjectUri` in `repo`'s workspace. */
export function getNewUpdateHref(repo: Did, subjectUri: AtUri) {
  return `${getWorkspaceHref(repo)}/projects/new-update?subject=${encodeURIComponent(subjectUri)}`;
}

/** Dedicated page to edit update `rkey` in `repo`'s workspace. */
export function getEditUpdateHref(repo: Did, rkey: string, subjectUri: AtUri) {
  return `${getWorkspaceHref(repo)}/projects/edit-update/${encodeURIComponent(rkey)}?subject=${encodeURIComponent(subjectUri)}`;
}

/** Canonical page for a project, activity, or funding receipt AT-URI, or null for other collections. */
export function getSubjectHref(uri: AtUri): string | null {
  const did = getDidFromUri(uri);
  const collection = getCollectionFromUri(uri);
  const rkey = getRkeyFromUri(uri);
  if (collection === "org.hypercerts.collection") return getProjectHref({ authorDid: did, rkey });
  if (collection === "org.hypercerts.claim.activity") return getActivityHref(uri);
  if (collection === "org.hypercerts.funding.receipt") {
    return getReceiptHref({ recorderDid: did, rkey });
  }
  return null;
}

/** Whether a pathname is `base` or a page under it, for marking navigation current. */
export const createPathMatcher = (base: string) => (pathname: string) =>
  pathname === base || pathname.startsWith(`${base}/`);
