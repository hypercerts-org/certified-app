import { Heading, IdentityLink, Skeleton, Text } from "@hypercerts-org/ui-react";
import { identityOf } from "@/components/actor";
import { IntentLink } from "@/components/intent-link";
import { activityMeta } from "@/components/records";
import type { ActivityCard } from "@/lib/hypercerts/views";
import { activityHref, actorHref } from "@/lib/routes";

// Presentational cards. They render the same on the server (first page) and on
// the client (pages loaded later), so they take only plain view models.

/** Keys for n placeholders of a skeleton, which have no identity of their own. */
export const skeletonSlots = (n: number) => Array.from({ length: n }, (_, i) => `slot-${i}`);

/** Indexed external image (many PDS hosts, so raw `<img>` rather than `next/image`). */
export function ExternalImage({ src, className }: { src: string; className?: string }) {
  return (
    // biome-ignore lint/performance/noImgElement: indexed images come from many hosts
    <img src={src} alt="" loading="lazy" decoding="async" className={className} />
  );
}

/**
 * An activity as a post, like a blog's: its title, the start of its text,
 * its meta line (as its row has it) and its author when not the page's own
 * account (`ownerDid`), its picture beside them. Activities are often updates
 * to a project, so this is how a list of them reads everywhere. The whole
 * post leads to the activity.
 */
export function ActivityPost({
  activity,
  ownerDid,
}: {
  activity: ActivityCard;
  ownerDid?: string;
}) {
  const meta = activityMeta(activity);
  const byOther = activity.author.did !== ownerDid;
  return (
    <li className="post">
      <div className="post-text">
        <Heading level={2} size="heading">
          <IntentLink href={activityHref(activity.uri)} className="card-link" dir="auto">
            {activity.title}
          </IntentLink>
        </Heading>
        {activity.summary && (
          <Text className="post-excerpt" dir="auto">
            {activity.summary}
          </Text>
        )}
        {(meta || byOther) && (
          <Text as="p" size="body-sm" tone="muted" className="post-meta">
            {meta}
            {byOther && (
              <>
                {meta && " · "}
                by{" "}
                <IdentityLink
                  {...identityOf(activity.author)}
                  href={actorHref(activity.author)}
                  avatar={false}
                  className="above-card-link"
                />
              </>
            )}
          </Text>
        )}
      </div>
      {activity.imageUrl && (
        <div className="post-image">
          <ExternalImage src={activity.imageUrl} />
        </div>
      )}
    </li>
  );
}

/** Posts on their way: a title, lines of text, and a picture beside them. */
export function ActivityPostsSkeleton({ count = 3 }: { count?: number }) {
  return (
    <div className="posts divided" aria-hidden>
      {skeletonSlots(count).map((slot) => (
        <div key={slot} className="post">
          <div className="post-text">
            <Skeleton variant="line" className="skeleton-card-title" />
            <Skeleton variant="text" lines={3} />
          </div>
          <Skeleton variant="box" className="post-image" />
        </div>
      ))}
    </div>
  );
}
