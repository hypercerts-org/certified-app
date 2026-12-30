"use client";

// A workspace's history ("Recent activity"): everything this account has
// published, updated, commented on, liked, endorsed, evaluated, measured, or
// followed, newest first, with Load more pagination.

import { Button, Skeleton, Text } from "@hypercerts-org/ui-react";
import {
  Activity,
  Attachment,
  Badge,
  Evaluation,
  Heart,
  History,
  type HypercertsIcon,
  List,
  Measurement,
  Megaphone,
  MessageCircle,
  Plus,
  Projects,
  Recognition,
  Search,
  UserPlus,
} from "@hypercerts-org/ui-react/icons";
import { useCallback } from "react";
import { getSkeletonKeys } from "@/components/records/cards";
import { Empty } from "@/components/ui/empty";
import { IntentLink } from "@/components/ui/intent-link";
import { LoadMoreFooter } from "@/components/ui/load-more-footer";
import { useCursorPages } from "@/hooks/use-cursor-pages";
import { getWorkspaceHref } from "@/lib/navigation/routes";
import type { Did } from "@/lib/records/identifiers";
import type {
  WorkspaceHistoryItem,
  WorkspaceHistoryKind,
  WorkspaceScope,
} from "@/server/hypercerts/queries";
import type { Page } from "@/server/hypercerts/views";

const KIND_ICON: Record<WorkspaceHistoryKind, HypercertsIcon> = {
  activity: Activity,
  project: Projects,
  list: List,
  update: Megaphone,
  comment: MessageCircle,
  attachment: Attachment,
  like: Heart,
  repost: Megaphone,
  endorsement: Recognition,
  badge: Badge,
  evaluation: Evaluation,
  measurement: Measurement,
  "account-follow": UserPlus,
  "project-follow": UserPlus,
};

function HistoryRow({ item }: { item: WorkspaceHistoryItem }) {
  const Icon = KIND_ICON[item.kind];
  const contextPrep = item.kind === "badge" ? " to " : " on ";
  const actionText =
    item.actor && item.action.length > 0
      ? `${item.action[0].toLowerCase()}${item.action.slice(1)}`
      : item.action;

  return (
    <li className="history-row">
      {item.imageUrl ? (
        <span className="history-icon history-icon-image" aria-hidden>
          {/* biome-ignore lint/performance/noImgElement: indexed images come from many hosts */}
          <img src={item.imageUrl} alt="" loading="lazy" />
        </span>
      ) : (
        <span className="history-icon" aria-hidden>
          <Icon size={15} strokeWidth={1.75} />
        </span>
      )}
      <div className="history-body">
        <p className="history-line">
          {item.actor && (
            <>
              <IntentLink href={item.actor.href} className="history-actor" dir="auto">
                {item.actor.label}
              </IntentLink>{" "}
            </>
          )}
          <span className="history-action">{actionText}</span>
          {item.target && (
            <>
              {" "}
              <IntentLink href={item.target.href} className="history-target" dir="auto">
                {item.target.label}
              </IntentLink>
            </>
          )}
          {item.context && (
            <>
              <span className="history-action">{contextPrep}</span>
              <IntentLink href={item.context.href} className="history-target" dir="auto">
                {item.context.label}
              </IntentLink>
            </>
          )}
        </p>
        {item.snippet && (
          <Text size="body-sm" tone="muted" className="history-snippet clamp" dir="auto">
            {item.snippet}
          </Text>
        )}
      </div>
      {item.dateLabel && <span className="history-date">{item.dateLabel}</span>}
    </li>
  );
}

/** Paginated chronological log of actions taken by `did`, with Load more. */
export function WorkspaceHistory({
  did,
  initial,
  includeGroups = false,
  scope,
}: {
  did: Did;
  initial: Page<WorkspaceHistoryItem>;
  includeGroups?: boolean;
  scope?: WorkspaceScope;
}) {
  const nextPageUrl = useCallback(
    (cursor: string) =>
      `/api/workspace-history?${new URLSearchParams({
        did,
        ...(scope && scope !== "all" ? { scope } : {}),
        ...(cursor ? { cursor } : {}),
      })}`,
    [did, scope],
  );
  const { items, hasMore, loading, error, loadMore } = useCursorPages(
    initial,
    nextPageUrl,
    (item: WorkspaceHistoryItem) => item.key,
  );

  if (items.length === 0) {
    const work = `${getWorkspaceHref(did)}/projects`;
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
            <Button href={`${getWorkspaceHref(did)}/profile`} variant="secondary" size="sm">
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
      <ul className="history-list divided">
        {items.map((item) => (
          <HistoryRow key={item.key} item={item} />
        ))}
      </ul>
      <LoadMoreFooter error={error} hasMore={hasMore} loading={loading} onLoadMore={loadMore} />
    </div>
  );
}

/** Co-located skeleton shaped like `WorkspaceHistory`'s compact log rows. */
export function WorkspaceHistorySkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <ul className="history-list divided" aria-hidden>
      {getSkeletonKeys(rows).map((slot) => (
        <li key={slot} className="history-row">
          <Skeleton variant="circle" className="history-icon-skeleton" />
          <div className="history-body">
            <Skeleton variant="line" className="skeleton-card-title" />
            <Skeleton variant="line" className="skeleton-card-meta" />
          </div>
        </li>
      ))}
    </ul>
  );
}
