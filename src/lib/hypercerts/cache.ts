// Cache tags for public, indexed data, shared by the reads that tag it
// (./queries) and the actions that expire it. Their lifetime is the "public"
// cacheLife profile in next.config.ts.
export const tags = {
  /** Signed-in browser session read via `"use cache: private"` (`getUser()`). */
  session: () => "session",
  actor: (did: string) => `actor:${did}`,
  /** Remote DID document, verified handle, and PDS URL (`src/lib/identity.ts`). */
  identity: (did: string) => `identity:${did}`,
  /** Chronological profile activity feed (`queries/profile-feed.ts`). */
  feed: (did: string) => `feed:${did}`,
  handle: (handle: string) => `handle:${handle.toLowerCase()}`,
  activities: (author: string) => `activities:${author}`,
  projects: (author: string) => `projects:${author}`,
  project: (uri: string) => `project:${uri}`,
  /** Explore's network-wide lists of projects and accounts. */
  explore: () => "explore",
  /** Cached network-wide endorsement & badge graph snapshots for `/graph`. */
  networkGraph: () => "network-graph",
  /** Cached network-wide funding receipts snapshot for `/funding`. */
  networkFunding: () => "network-funding",
  /** Per-user CGS memberships cached privately for display. */
  memberships: (did: string) => `memberships:${did}`,
  /** Per-group CGS member list cached privately for display. */
  groupMembers: (did: string) => `group-members:${did}`,
  endorsements: (did: string) => `endorsements:${did}`,
  badges: (did: string) => `badges:${did}`,
  badge: (uri: string) => `badge:${uri}`,
  list: (uri: string) => `list:${uri}`,
  /** Receipts to, from or for this account or record. */
  funding: (subject: string) => `funding:${subject}`,
  /** A single funding receipt record. */
  receipt: (uri: string) => `receipt:${uri}`,
  follows: (did: string) => `follows:${did}`,
  /** The location records an account published (the location picker's "My locations"). */
  locations: (did: string) => `locations:${did}`,
  /** What others add to a record: evaluations, measurements, attachments. */
  context: (uri: string) => `context:${uri}`,
  /** Evaluations authored by an actor DID. */
  evaluations: (did: string) => `evaluations:${did}`,
  /** Like counts for a subject record AT-URI. */
  likes: (uri: string) => `likes:${uri}`,
  /** Likes authored by an actor DID. */
  actorLikes: (did: string) => `actor-likes:${did}`,
  /** Repost counts for a subject record AT-URI. */
  reposts: (uri: string) => `reposts:${uri}`,
  /** Reposts authored by an actor DID. */
  actorReposts: (did: string) => `actor-reposts:${did}`,
};
