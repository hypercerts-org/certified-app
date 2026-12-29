// Accounts: the card shown everywhere, the full profile, and rows of followers.

import "server-only";

import type { app, org } from "@hypercerts-org/api";
import type { AtUri, Did } from "@/lib/records/identifiers";
import { toSafeUrl } from "@/lib/safe-url";
import {
  formatDate,
  formatMonth,
  getAvatarUrl,
  getImageUrl,
  getPlainText,
  toIsoDate,
} from "./fields";

/** A follow record: what unfollowing deletes. */
export type FollowRef = { uri: AtUri; cid: string };

type ActorView = org.hypercerts.api.defs.ActorView;

type CollectionActorView = org.hypercerts.collection.getCollection.CollectionActorView;

type ProfileView = org.hypercerts.api.defs.ProfileView;

/** The profile fields this app edits. */
type ProfileFields = { displayName: string; description: string };

/** One version of an account's profile record: which version, and its fields. */
export type ProfileVersion = ProfileFields & { uri: AtUri; cid: string };

export function toProfileVersion(view: ProfileView): ProfileVersion {
  return {
    uri: view.uri,
    cid: view.cid,
    displayName: view.record.displayName ?? "",
    description: view.record.description ?? "",
  };
}

export type ActorCard = {
  did: Did;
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
  /** An organization's links, http(s) only (toSafeUrl), with their labels ("Donation page"). */
  urls: { url: string; label: string | null }[];
  /** An organization's registered name. */
  legalName: string | null;
  /** The contact address an organization chose to show, when it looks like one. */
  publicEmail: string | null;
  /** The profile's website, if it has one: http(s) only (toSafeUrl). */
  website: string | null;
  longDescription: string | null;
  foundedLabel: string | null;
  /** When it was founded, as an ISO date, for structured data (JSON-LD). */
  foundedDate: string | null;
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
  joinedLabel: string | null;
}

/** An account in a list of people: who follows, who endorsed, and when. */
export type PersonRow = {
  /** The follow or award record, as a stable key. */
  uri: AtUri;
  actor: ActorCard;
  note: string | null;
  dateLabel: string | null;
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
 * getActorName prefers the handle to the DID.
 */
export function toActorCard(
  actor: AnyActorView | ContributorActorView | FollowView | LikeView,
): ActorCard {
  const profile = actor.profile?.record;
  const organization = "organization" in actor ? actor.organization?.record : undefined;
  const rawHandle = "handle" in actor ? actor.handle : null;
  return {
    did: actor.did,
    handle: rawHandle && rawHandle !== "handle.invalid" ? rawHandle : null,
    displayName: profile?.displayName || organization?.legalName?.trim() || actor.did,
    description:
      profile?.description?.trim() || getPlainText(organization?.longDescription) || null,
    avatarUrl: getAvatarUrl(actor.did, profile?.avatar),
    isOrganization: Boolean(organization),
  };
}

/** An organization that asked not to be listed: lists and search leave it out. */
export function isUnlisted(actor: AnyActorView): boolean {
  return actor.organization?.record.visibility === "unlisted";
}

export function toActorDetail(actor: AnyActorView): ActorDetail {
  const organization = actor.organization?.record;
  const profile = actor.profile?.record;
  return {
    ...toActorCard(actor),
    profile: {
      displayName: profile?.displayName ?? "",
      description: profile?.description ?? "",
    },
    organizationTypes: organization?.organizationType ?? [],
    urls: (organization?.urls ?? []).flatMap((link) => {
      const url = toSafeUrl(link.url);
      return url ? [{ url, label: link.label?.trim() || null }] : [];
    }),
    legalName: organization?.legalName?.trim() || null,
    publicEmail: toEmailAddress(organization?.publicEmail),
    website: toSafeUrl(profile?.website),
    avatarFullUrl: getImageUrl(actor.did, profile?.avatar, "avatar"),
    bannerUrl: getImageUrl(actor.did, profile?.banner, "banner"),
    pronouns: profile?.pronouns || null,
    joinedLabel: formatMonth(profile?.createdAt),
    longDescription: getPlainText(organization?.longDescription),
    // "Feb 2023", as the staging redesign shows it.
    foundedLabel: formatMonth(organization?.foundedDate),
    foundedDate: toIsoDate(organization?.foundedDate),
    hasLocation: "location" in actor && Boolean(actor.location?.record),
    hasProfile: Boolean(profile),
    unlisted: isUnlisted(actor),
  };
}

/**
 * An email address to show and link (mailto:), or null unless it is one
 * plain address. Records are written by anyone; this keeps the link from
 * carrying anything else.
 */
export function toEmailAddress(value: string | undefined): string | null {
  const text = value?.trim();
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
    dateLabel: formatDate(view.follow.record.createdAt),
  };
}
