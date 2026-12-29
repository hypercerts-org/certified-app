// Stream the first timeline page with this visit's permissions and engagement.

import { randomUUID } from "node:crypto";
import { connection } from "next/server";
import type { AtUri } from "@/lib/records/identifiers";
import { getActingAs } from "@/server/auth/acting-as";
import { getHandle } from "@/server/external/identity";
import { canPublishForAccount } from "@/server/groups/memberships";
import { getTimelineForVisit } from "@/server/hypercerts/queries";
import type { ActorCard } from "@/server/hypercerts/views";
import { type TimelineNoun, TimelinePosts } from "./timeline-posts";

export async function RecordTimeline({
  uri,
  owner,
  href,
  noun,
  emptyless,
}: {
  uri: AtUri;
  owner: ActorCard;
  href: string;
  noun: TimelineNoun;
  emptyless?: boolean;
}) {
  await connection();
  const viewer = getActingAs();
  const [initial, handle, canPostUpdate] = await Promise.all([
    viewer.then((did) => getTimelineForVisit(uri, undefined, did ?? undefined)),
    owner.handle ?? getHandle(owner.did),
    canPublishForAccount(owner.did),
  ]);
  // Edits, deletions and role changes can leave both the viewer and first cursor unchanged.
  const revision = `${(await viewer) ?? "anonymous"}:${randomUUID()}`;
  return (
    <TimelinePosts
      initial={initial}
      revision={revision}
      owner={{ ...owner, handle }}
      uri={uri}
      href={href}
      noun={noun}
      emptyless={emptyless}
      canPostUpdate={canPostUpdate}
    />
  );
}
