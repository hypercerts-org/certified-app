// A profile's feed: what an account did, newest first.
//
// Work it published, endorsements and badges, follows, funding. Events that
// come in numbers (gifts, followers, badges awarded) are grouped per day into
// one row.

import "server-only";

import type { ActivityCard } from "./activities";
import type { ActorCard } from "./actors";
import type { BadgeCard } from "./badges";
import type { ProjectCard } from "./projects";

/** A badge or project as a feed row names it: its title and its page. */
export type FeedLink = { title: string; href: string };

/** One event, as read from the API (cached per page): DIDs, not cards yet. */
export type FeedEvent = { key: string; time: number } & (
  | { kind: "activity"; activity: ActivityCard }
  | { kind: "project"; project: ProjectCard }
  | { kind: "endorsed"; subject: string | null; badge: string | null; note: string | null }
  | { kind: "endorsedBy"; issuer: ActorCard; badge: string | null; note: string | null }
  | { kind: "badge"; badge: BadgeCard }
  | { kind: "awarded"; badge: FeedLink; recipient: string | null }
  | { kind: "follower"; actor: ActorCard }
  | { kind: "followed"; actor: ActorCard }
  | { kind: "followedProject"; project: FeedLink }
  | {
      kind: "gift";
      direction: "received" | "given" | "recorded";
      value: number | null;
      currency: string | null;
      /** Who gave it, as a key for counting donors; null when anonymous. */
      donor: string | null;
      /**
       * What the post names for it: for gifts received, the donor's DID; for
       * gifts given or recorded, the record it was for (an AT-URI), else the
       * receiving account's DID. Null when it names nothing.
       */
      counterpart: string | null;
      /** A wallet the gift went to, when the receipt names only an address. */
      wallet: FeedTarget | null;
    }
);

/** What a gift post names: an account, or the project or activity it was for. */
export type FeedTarget =
  | { kind: "account"; actor: ActorCard }
  | { kind: "record"; uri: string; title: string; href: string; imageUrl: string | null }
  | { kind: "wallet"; address: string; label: string; href: string | null };

/** A row of the feed: one event, or a day's events of one kind together. */
export type FeedRow = { key: string; dateLabel: string | null } & (
  | { kind: "activity"; activity: ActivityCard }
  | { kind: "project"; project: ProjectCard }
  | {
      kind: "endorsed";
      /** The accounts endorsed that day with this kind of endorsement; the rest counted. */
      subjects: ActorCard[];
      count: number;
      badge: string | null;
      /** The note, when the row is one endorsement. */
      note: string | null;
    }
  | { kind: "endorsedBy"; issuer: ActorCard; badge: string | null; note: string | null }
  | { kind: "badge"; badge: BadgeCard }
  | { kind: "awarded"; badge: FeedLink; count: number; recipients: ActorCard[] }
  | { kind: "followers" | "following"; count: number; actors: ActorCard[] }
  | { kind: "projectsFollowed"; count: number; projects: FeedLink[] }
  | {
      kind: "gifts";
      direction: "received" | "given" | "recorded";
      count: number;
      totals: { currency: string; amount: string }[];
      donors: number;
      /** The first few it went to (or came from), linked; and how many there were. */
      targets: FeedTarget[];
      targetCount: number;
    }
);
