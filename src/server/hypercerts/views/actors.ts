// Accounts: the card shown everywhere, the full profile, and rows of followers.

import "server-only";

import type { app, org } from "@hypercerts-org/api";
import { safeUrl } from "@/lib/safe-url";
import {
  asRecord,
  asString,
  avatarUrl,
  formatDate,
  formatMonth,
  imageUrl,
  isoDate,
  plainText,
} from "./fields";

/** A follow record: what unfollowing deletes. */
export type FollowRef = { uri: string; cid: string };

type ActorView = org.hypercerts.api.defs.ActorView;

type CollectionActorView = org.hypercerts.collection.getCollection.CollectionActorView;

type ProfileView = org.hypercerts.api.defs.ProfileView;

/** The profile fields this app edits. */
type ProfileFields = { displayName: string; description: string };

/** One version of an account's profile record: which version, and its fields. */
export type ProfileVersion = ProfileFields & { uri: string; cid: string };

export function toProfileVersion(view: ProfileView): ProfileVersion {
  return {
    uri: view.uri,
    cid: view.cid,
    displayName: asString(view.record.displayName) ?? "",
    description: asString(view.record.description) ?? "",
  };
}

export type ActorCard = {
  did: string;
  /** Its handle, verified both ways, for links (queries fill it in); null without one. */
  handle: string | null;
  displayName: string;
  description: string | null;
  avatarUrl: string | null;
  isOrganization: boolean;
};

export interface ActorDetail extends ActorCard {
  /** The profile record's own fields, without display fallbacks. */
  profile: ProfileFields;
  organizationTypes: string[];
  /** An organization's links, http(s) only (safeUrl), with their labels ("Donation page"). */
  urls: { url: string; label: string | null }[];
  /** An organization's registered name. */
  legalName: string | null;
  /** The contact address an organization chose to show, when it looks like one. */
  publicEmail: string | null;
  /** The profile's website, if it has one: http(s) only (safeUrl). */
  website: string | null;
  longDescription: string | null;
  foundedDate: string | null;
  /** Raw ISO 8601 founding date for structured data (JSON-LD). */
  foundedDateIso: string | null;
  /** Whether the actor's indexed view carries a primary location record. */
  hasLocation: boolean;
  /** Whether the account has a Certified profile record. */
  hasProfile: boolean;
  /** An organization that asked not to be listed: Explore and search engines leave it out. */
  unlisted: boolean;
  /** Full-size avatar for the picture viewer (1000px CDN preset or original URI). */
  avatarFullUrl: string | null;
  bannerUrl: string | null;
  pronouns: string | null;
  /** When the profile was created, as "Jun 2026". */
  joined: string | null;
}

/** An account in a list of people: who follows, who endorsed, and when. */
export type PersonRow = {
  /** The follow or award record, as a stable key. */
  uri: string;
  actor: ActorCard;
  note: string | null;
  date: string | null;
  /** For an endorsement: its badge's title, what kind it is ("Trusted Evaluator"). */
  badge?: string | null;
  /** A received endorsement its subject hid from its profile (a "rejected" response). */
  hidden?: boolean;
  /** For a follow: the follow record itself, which unfollowing deletes. */
  follow?: FollowRef;
};

/** A contributor's account: its profile, but not whether it is an organization. */
type ContributorActorView = org.hypercerts.claim.getActivity.ContributorActorView;

type AnyActorView = ActorView | CollectionActorView;

/** A follow, with the account that follows (or is followed). */
type FollowView =
  | app.certified.graph.getFollow.ActorFollowView
  | app.certified.graph.listEntityFollowers.EntityFollowerView;

/** A like, with the account that liked. */
type LikeView = app.certified.feed.getLikes.LikeView;

/**
 * Without a profile name, show the organization's legal name. With neither,
 * nameOf prefers the handle to the DID.
 */
export function toActorCard(
  actor: AnyActorView | ContributorActorView | FollowView | LikeView,
): ActorCard {
  const profile = actor.profile?.record;
  const organization = "organization" in actor ? actor.organization?.record : undefined;
  const rawHandle = "handle" in actor ? asString(actor.handle) : null;
  return {
    did: actor.did,
    handle: rawHandle && rawHandle !== "handle.invalid" ? rawHandle : null,
    displayName:
      asString(profile?.displayName) || asString(organization?.legalName)?.trim() || actor.did,
    description:
      asString(profile?.description)?.trim() || plainText(organization?.longDescription) || null,
    avatarUrl: avatarUrl(actor.did, profile?.avatar),
    isOrganization: Boolean(organization),
  };
}

export function toActorDetail(actor: AnyActorView): ActorDetail {
  const organization = actor.organization?.record;
  const profile = actor.profile?.record;
  return {
    ...toActorCard(actor),
    profile: {
      displayName: asString(profile?.displayName) ?? "",
      description: asString(profile?.description) ?? "",
    },
    organizationTypes: Array.isArray(organization?.organizationType)
      ? organization.organizationType.filter((t): t is string => typeof t === "string")
      : [],
    urls: (Array.isArray(organization?.urls) ? organization.urls : []).flatMap((entry) => {
      const url = safeUrl(asRecord(entry)?.url);
      return url ? [{ url, label: asString(asRecord(entry)?.label)?.trim() || null }] : [];
    }),
    legalName: asString(organization?.legalName)?.trim() || null,
    publicEmail: emailAddress(organization?.publicEmail),
    website: safeUrl(profile?.website),
    avatarFullUrl: imageUrl(actor.did, profile?.avatar, "avatar"),
    bannerUrl: imageUrl(actor.did, profile?.banner, "banner"),
    pronouns: asString(profile?.pronouns),
    joined: formatMonth(profile?.createdAt),
    longDescription: plainText(organization?.longDescription),
    // "Feb 2023", as the staging redesign shows it.
    foundedDate: formatMonth(organization?.foundedDate),
    foundedDateIso: isoDate(organization?.foundedDate),
    hasLocation: "location" in actor && Boolean(actor.location?.record),
    hasProfile: Boolean(profile),
    unlisted: organization?.visibility === "unlisted",
  };
}

/**
 * An email address to show and link (mailto:), or null unless it is one
 * plain address. Records are written by anyone; this keeps the link from
 * carrying anything else.
 */
export function emailAddress(value: unknown): string | null {
  const text = asString(value)?.trim();
  if (!text || text.length > 254) return null;
  // The part before @ without spaces, separators or a query; the domain
  // letters, digits, hyphens and dots, so the link can't carry a subject or body.
  return /^[^\s@<>()",;:?&=/%]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/.test(text) ? text : null;
}

/** A follow as a row of people: the account, and when it followed. */
export function toFollowRow(view: FollowView): PersonRow {
  return {
    uri: view.follow.uri,
    actor: toActorCard(view),
    note: null,
    date: formatDate(view.follow.record.createdAt),
  };
}
