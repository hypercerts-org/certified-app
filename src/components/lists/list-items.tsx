// A list's items as rows, each as what it points to: an account (avatar,
// name, handle), a project or an activity (picture, title, author), or an
// endorsement (who endorsed whom). Plain view models only: the rows also
// render in the browser, for "Load more" and the workspace's selection.

import { Avatar, IdentityLink, Skeleton, Text } from "@hypercerts-org/ui-react";
import { ArrowRight, Badge } from "@hypercerts-org/ui-react/icons";
import type { ReactNode } from "react";
import {
  ActorHandle,
  ActorName,
  toAvatarProps,
  toIdentityProps,
} from "@/components/accounts/actor";
import { getSkeletonKeys } from "@/components/records/cards";
import { ActivityRow, ProjectRow } from "@/components/records/records";
import { IntentLink } from "@/components/ui/intent-link";
import { getActorHref, getBadgeHref } from "@/lib/navigation/routes";
import type { Did } from "@/lib/records/identifiers";
import type { ListItem } from "@/server/hypercerts/views";

/** One item's content (no row of its own: the caller adds the row and a checkbox). */
function ListItemContent({ item, ownerDid }: { item: ListItem; ownerDid?: Did }) {
  switch (item.kind) {
    case "account":
      return (
        <IntentLink href={getActorHref(item.actor)} className="list-item-main">
          <Avatar {...toAvatarProps(item.actor)} />
          <span className="list-item-text">
            <ActorName actor={item.actor} className="list-item-title" />
            <ActorHandle actor={item.actor} className="list-item-meta" />
          </span>
        </IntentLink>
      );
    case "project":
      return (
        <ProjectRow
          project={item.project}
          end={
            item.author && (
              <IdentityLink
                {...toIdentityProps(item.author)}
                href={getActorHref(item.author)}
                className="list-item-who"
              />
            )
          }
        />
      );
    case "activity":
      return (
        <ActivityRow
          activity={item.activity}
          end={
            <IdentityLink
              {...toIdentityProps(item.activity.author)}
              href={getActorHref(item.activity.author)}
              className="list-item-who"
            />
          }
        />
      );
    case "endorsement":
      // Own endorsements on the list owner's list don't need to repeat `owner →` on every row.
      if (ownerDid && item.issuer.did === ownerDid && item.subject) {
        return (
          <IntentLink href={getActorHref(item.subject)} className="list-item-main">
            <Avatar {...toAvatarProps(item.subject)} />
            <span className="list-item-text">
              <ActorName actor={item.subject} className="list-item-title" />
              <span className="list-item-meta">
                <ActorHandle actor={item.subject} />
                {item.dateLabel && ` · ${item.dateLabel}`}
              </span>
            </span>
          </IntentLink>
        );
      }
      return (
        <span className="list-item-main list-item-endorsement">
          <IdentityLink
            {...toIdentityProps(item.issuer)}
            href={getActorHref(item.issuer)}
            className="list-item-who"
          />
          <ArrowRight size={16} aria-label="endorsed" />
          {item.subject ? (
            <IdentityLink
              {...toIdentityProps(item.subject)}
              href={getActorHref(item.subject)}
              className="list-item-who"
            />
          ) : (
            <span>an account</span>
          )}
          {item.dateLabel && <span className="list-item-meta">{item.dateLabel}</span>}
        </span>
      );
    case "badge":
      return (
        <div className="list-item-main">
          <span className="badge-icon">
            {item.badge.iconUrl ? (
              // biome-ignore lint/performance/noImgElement: Bluesky's CDN, already sized
              <img src={item.badge.iconUrl} alt="" loading="lazy" />
            ) : (
              <Badge size={20} strokeWidth={1.5} aria-hidden />
            )}
          </span>
          <span className="list-item-text">
            <IntentLink href={getBadgeHref(item.badge)} className="list-item-title">
              <span dir="auto">{item.badge.title}</span>
            </IntentLink>
            <span className="list-item-meta list-item-endorsement">
              <IdentityLink
                {...toIdentityProps(item.badge.issuer)}
                href={getActorHref(item.badge.issuer)}
                className="list-item-who"
              />
              {item.recipient && (
                <>
                  <ArrowRight size={14} aria-label="awarded to" />
                  {item.recipient.kind === "account" ? (
                    <IdentityLink
                      {...toIdentityProps(item.recipient.actor)}
                      href={getActorHref(item.recipient.actor)}
                      className="list-item-who"
                    />
                  ) : (
                    <IntentLink href={item.recipient.href} className="list-item-who">
                      {item.recipient.title}
                    </IntentLink>
                  )}
                </>
              )}
              {item.badge.awardedLabel && <span>· {item.badge.awardedLabel}</span>}
            </span>
          </span>
        </div>
      );
    case "missing":
      return (
        <Text as="span" size="body-sm" tone="muted">
          A record that's no longer available
        </Text>
      );
  }
}

/** Items as rows; `start` adds something before each (the workspace's checkbox). */
export function ListItemRows({
  items,
  ownerDid,
  start,
}: {
  items: ListItem[];
  ownerDid?: Did;
  start?: (item: ListItem) => ReactNode;
}) {
  return (
    <ul className="list-items divided">
      {items.map((item) => (
        <li key={item.uri} className="list-item">
          {start?.(item)}
          <ListItemContent item={item} ownerDid={ownerDid} />
        </li>
      ))}
    </ul>
  );
}

/** Item rows on their way. */
export function ListItemsSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div className="list-items divided" aria-hidden>
      {getSkeletonKeys(rows).map((slot) => (
        <div key={slot} className="list-item">
          <div className="skeleton-identity">
            <Skeleton variant="box" className="skeleton-person-avatar" />
            <Skeleton variant="text" lines={2} className="record-row-text" />
          </div>
        </div>
      ))}
    </div>
  );
}
