"use client";

// Private workspace activity trail ("Your activity"): chronological log of
// everything this account has published, updated, commented on, liked,
// endorsed, evaluated, measured, or followed, with Load more pagination.

import { Button, Skeleton, Text } from "@hypercerts-org/ui-react";
import { useCallback } from "react";
import {
  Activity,
  Attachment,
  Badge,
  type CertifiedIcon,
  Evaluation,
  Heart,
  History,
  List,
  Measurement,
  Megaphone,
  MessageCircle,
  Plus,
  Projects,
  Recognition,
  Search,
  UserPlus,
} from "@/components/icons";
import { skeletonSlots } from "@/components/records/cards";
import { Empty } from "@/components/ui/empty";
import { IntentLink } from "@/components/ui/intent-link";
import { LoadMoreFooter } from "@/components/ui/load-more-footer";
import { useCursorPages } from "@/hooks/use-cursor-pages";
import { workspaceHref } from "@/lib/navigation/routes";
import type {
  WorkspaceTrailItem,
  WorkspaceTrailKind,
  WorkspaceTrailScope,
} from "@/server/hypercerts/queries";
import type { Page } from "@/server/hypercerts/views";

const KIND_ICON: Record<WorkspaceTrailKind, CertifiedIcon> = {
  activity: Activity,
  project: Projects,
  list: List,
  update: Megaphone,
  comment: MessageCircle,
  attachment: Attachment,
  like: Heart,
  endorsement: Recognition,
  badge: Badge,
  evaluation: Evaluation,
  measurement: Measurement,
  follow: UserPlus,
};

function TrailRow({ item }: { item: WorkspaceTrailItem }) {
  const Icon = KIND_ICON[item.kind];
  const contextPrep = item.kind === "badge" ? " to " : " on ";
  const actionText =
    item.actor && item.action.length > 0
      ? `${item.action[0].toLowerCase()}${item.action.slice(1)}`
      : item.action;

  return (
    <li className="trail-row">
      {item.imageUrl ? (
        <span className="trail-icon trail-icon-image" aria-hidden>
          {/* biome-ignore lint/performance/noImgElement: indexed images come from many hosts */}
          <img src={item.imageUrl} alt="" loading="lazy" />
        </span>
      ) : (
        <span className="trail-icon" aria-hidden>
          <Icon size={15} strokeWidth={1.75} />
        </span>
      )}
      <div className="trail-body">
        <p className="trail-line">
          {item.actor && (
            <>
              <IntentLink href={item.actor.href} className="trail-actor" dir="auto">
                {item.actor.label}
              </IntentLink>{" "}
            </>
          )}
          <span className="trail-action">{actionText}</span>
          {item.target && (
            <>
              {" "}
              <IntentLink href={item.target.href} className="trail-target" dir="auto">
                {item.target.label}
              </IntentLink>
            </>
          )}
          {item.context && (
            <>
              <span className="trail-action">{contextPrep}</span>
              <IntentLink href={item.context.href} className="trail-target" dir="auto">
                {item.context.label}
              </IntentLink>
            </>
          )}
        </p>
        {item.snippet && (
          <Text size="body-sm" tone="muted" className="trail-snippet clamp" dir="auto">
            {item.snippet}
          </Text>
        )}
      </div>
      {item.date && <span className="trail-date">{item.date}</span>}
    </li>
  );
}

/** Paginated chronological log of actions taken by `did`, with Load more. */
export function WorkspaceTrail({
  did,
  initial,
  includeGroups = false,
  scope,
}: {
  did: string;
  initial: Page<WorkspaceTrailItem>;
  includeGroups?: boolean;
  scope?: WorkspaceTrailScope;
}) {
  const nextPageUrl = useCallback(
    (cursor: string) =>
      `/api/workspace-trail?${new URLSearchParams({
        did,
        ...(scope && scope !== "all" ? { scope } : {}),
        ...(cursor ? { cursor } : {}),
      })}`,
    [did, scope],
  );
  const { items, hasMore, loading, error, loadMore } = useCursorPages(
    initial,
    nextPageUrl,
    (item: WorkspaceTrailItem) => item.key,
  );

  if (items.length === 0) {
    const work = `${workspaceHref(did)}/projects`;
    const emptyDescription =
      scope === "groups"
        ? "Activity from your organizations will show up here."
        : scope === "personal"
          ? "Activity from your account will show up here."
          : includeGroups
            ? "Activity from you and your organizations will show up here."
            : "Activity from this organization will show up here.";
    return (
      <Empty
        icon={History}
        title="No activity yet"
        description={emptyDescription}
        action={
          <div className="empty-actions">
            <Button href={`${work}/new-project`} variant="primary" size="sm">
              <Plus size={16} aria-hidden />
              New project
            </Button>
            <Button href={`${workspaceHref(did)}/profile`} variant="secondary" size="sm">
              Edit profile
            </Button>
            <Button href="/explore" variant="secondary" size="sm">
              <Search size={16} aria-hidden />
              Explore
            </Button>
          </div>
        }
      />
    );
  }

  return (
    <div className="stack">
      <ul className="trail-list divided">
        {items.map((item) => (
          <TrailRow key={item.key} item={item} />
        ))}
      </ul>
      <LoadMoreFooter error={error} hasMore={hasMore} loading={loading} onLoadMore={loadMore} />
    </div>
  );
}

/** Co-located skeleton shaped like `WorkspaceTrail`'s compact log rows. */
export function WorkspaceTrailSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <ul className="trail-list divided" aria-hidden>
      {skeletonSlots(rows).map((slot) => (
        <li key={slot} className="trail-row">
          <Skeleton variant="circle" className="trail-icon-skeleton" />
          <div className="trail-body">
            <Skeleton variant="line" className="skeleton-card-title" />
            <Skeleton variant="line" className="skeleton-card-meta" />
          </div>
        </li>
      ))}
    </ul>
  );
}
