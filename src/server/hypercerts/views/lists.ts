// Lists and their items.
//
// A list's items are strong references to records. Each shows as what it
// points to (an account, a project, an activity, an endorsement), whatever
// kind the list says it holds; one that can't be read shows as missing.

import "server-only";

import type { ActivityCard } from "./activities";
import type { ActorCard } from "./actors";
import type { BadgeCard } from "./badges";
import type { ProjectCard } from "./projects";

/** A list an account keeps: a collection with a staging-app list type. */
export type ListCard = {
  uri: string;
  /** Its record key: its page under the account (/{account}/lists/{rkey}). */
  rkey: string;
  title: string;
  /** "Accounts", "Activities", "Projects" or "Endorsements". */
  kind: string;
  itemCount: number;
  summary: string | null;
};

export type ListItem =
  | { kind: "account"; uri: string; actor: ActorCard }
  | { kind: "project"; uri: string; project: ProjectCard; author: ActorCard | null }
  | { kind: "activity"; uri: string; activity: ActivityCard }
  | {
      kind: "endorsement";
      uri: string;
      issuer: ActorCard;
      subject: ActorCard | null;
      dateLabel: string | null;
    }
  | {
      kind: "badge";
      uri: string;
      badge: BadgeCard;
      recipient:
        | { kind: "account"; actor: ActorCard }
        | { kind: "record"; title: string; href: string }
        | null;
    }
  | { kind: "missing"; uri: string };
