// Explore's rows: a project with its author and an account with its handle,
// each with how long ago it was created ("2d ago", then the date after a week).

import "server-only";

import { type ActorCard, toActorCard } from "./actors";
import { asString, dateFormat } from "./fields";
import { type CollectionView, type ProjectCard, toProjectCard } from "./projects";

/** When a record was created: for a `<time>` and for reading. */
export type Age = { iso: string; label: string };

export type ExploreProject = ProjectCard & { author: ActorCard; age: Age | null };

export type ExploreAccount = ActorCard & { age: Age | null };

const DAY = 86_400_000;

/** "Just now", "5m ago", "3h ago", "6d ago", then "12 Nov 2026". */
export function toAge(value: unknown, now: number): Age | null {
  const text = asString(value);
  if (!text) return null;
  const time = new Date(text).getTime();
  if (Number.isNaN(time)) return null;
  const elapsed = Math.max(0, now - time);
  const minutes = Math.floor(elapsed / 60_000);
  const label =
    minutes < 1
      ? "Just now"
      : minutes < 60
        ? `${minutes}m ago`
        : elapsed < DAY
          ? `${Math.floor(minutes / 60)}h ago`
          : elapsed < 7 * DAY
            ? `${Math.floor(elapsed / DAY)}d ago`
            : dateFormat.format(new Date(time));
  return { iso: new Date(time).toISOString(), label };
}

export function toExploreProject(collection: CollectionView, now: number): ExploreProject {
  return {
    ...toProjectCard(collection),
    author: toActorCard(collection.author),
    age: toAge(collection.record.createdAt, now),
  };
}
