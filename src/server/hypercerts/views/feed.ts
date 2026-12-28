// A profile's feed: what an account did, newest first.
//
// Work it published, endorsements and badges, follows, funding. Events that
// come in numbers (gifts, followers, badges awarded) are grouped per day into
// one row.

import "server-only";

import type { ActivityCard } from "./activities";
import type { ActorCard } from "./actors";
import type { BadgeCard } from "./badges";
import type { Attachment } from "./context";
import type { ProjectCard } from "./projects";

/** A badge or project as a feed row names it: its title and its page. */
export type FeedLink = { title: string; href: string };

/** What a gift post names: an account, or the project or activity it was for. */
export type FeedTarget =
  | { kind: "account"; actor: ActorCard }
  | { kind: "record"; uri: string; title: string; href: string; imageUrl: string | null }
  | { kind: "wallet"; address: string; label: string; href: string | null };

/** A row of the feed: one event, or a day's events of one kind together. */
export type FeedRow = { key: string; dateLabel: string | null } & (
  | { kind: "update"; update: Attachment; on: FeedLink | null }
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
