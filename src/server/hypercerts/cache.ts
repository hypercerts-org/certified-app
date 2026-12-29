// Cache tags for public, indexed data, shared by the reads that tag it
// (./queries) and the actions that expire it. Their lifetime is the "public"
// cacheLife profile in next.config.ts.
import "server-only";

import type { AtUri, Did } from "@/lib/records/identifiers";

export const tags = {
  /** Signed-in browser session read via `"use cache: private"` (`getUser()`). */
  session: () => "session",
  actor: (did: Did) => `actor:${did}`,
  /** Remote DID document, verified handle, and PDS URL (`src/server/external/identity.ts`). */
  identity: (did: Did) => `identity:${did}`,
  /** Chronological profile activity feed (`queries/event-pages.ts`). */
  feed: (did: Did) => `feed:${did}`,
  handle: (handle: string) => `handle:${handle.toLowerCase()}`,
  activities: (author: Did) => `activities:${author}`,
  projects: (author: Did) => `projects:${author}`,
  project: (uri: AtUri) => `project:${uri}`,
  /** Explore's network-wide lists of projects and accounts. */
  explore: () => "explore",
  /** Explore's Featured, kept for hours. */
  featured: () => "featured",
  /** Cached network-wide endorsement & badge graph snapshots for `/graph`. */
  networkGraph: () => "network-graph",
  /** Per-user CGS memberships cached privately for display. */
  memberships: (did: Did) => `memberships:${did}`,
  /** Per-group CGS member list cached privately for display. */
  groupMembers: (did: Did) => `group-members:${did}`,
  endorsements: (did: Did) => `endorsements:${did}`,
  /** Badges awarded to this account or record, or by this account. */
  badges: (subject: Did | AtUri) => `badges:${subject}`,
  badge: (uri: AtUri) => `badge:${uri}`,
  list: (uri: AtUri) => `list:${uri}`,
  /** Receipts to, from or for this account or record. */
  funding: (subject: Did | AtUri) => `funding:${subject}`,
  /** A single funding receipt record. */
  receipt: (uri: AtUri) => `receipt:${uri}`,
  follows: (did: Did) => `follows:${did}`,
  /** The location records an account published (the location picker's "My locations"). */
  locations: (did: Did) => `locations:${did}`,
  /** What others add to a record: evaluations, measurements, attachments. */
  context: (uri: AtUri) => `context:${uri}`,
  /** Evaluations authored by an actor DID. */
  evaluations: (did: Did) => `evaluations:${did}`,
  /** Like counts for a subject record AT-URI. */
  likes: (uri: AtUri) => `likes:${uri}`,
  /** Likes authored by an actor DID. */
  actorLikes: (did: Did) => `actor-likes:${did}`,
  /** Repost counts for a subject record AT-URI. */
  reposts: (uri: AtUri) => `reposts:${uri}`,
  /** Reposts authored by an actor DID. */
  actorReposts: (did: Did) => `actor-reposts:${did}`,
};
