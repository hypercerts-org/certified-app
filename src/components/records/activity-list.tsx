"use client";

// A project's activities as posts, with Load more.

import { Activity } from "@hypercerts-org/ui-react/icons";
import { useCallback } from "react";
import { Empty } from "@/components/ui/empty";
import { LoadMoreFooter } from "@/components/ui/load-more-footer";
import { useCursorPages } from "@/hooks/use-cursor-pages";
import type { AtUri, Did } from "@/lib/records/identifiers";
import type { ActivityCard, Page } from "@/server/hypercerts/views";
import { ActivityPost } from "./cards";

function getActivityPageUrl(projectUri: AtUri, cursor: string) {
  return `/api/activities?${new URLSearchParams({ cursor, project: projectUri })}`;
}

const getActivityKey = (activity: ActivityCard) => activity.uri;

/** A project's activities as posts (ActivityPost), with Load more. */
export function ActivityList({
  initial,
  projectUri,
  ownerDid,
}: {
  initial: Page<ActivityCard>;
  projectUri: AtUri;
  /** Whose page this is: its own activities don't name their author. */
  ownerDid?: Did;
}) {
  const nextPageUrl = useCallback(
    (cursor: string) => getActivityPageUrl(projectUri, cursor),
    [projectUri],
  );
  const { items, hasMore, loading, error, loadMore } = useCursorPages(
    initial,
    nextPageUrl,
    getActivityKey,
  );

  // A project page can come back empty after filtering (collection items that
  // are not activities) while later pages still hold activities, so the empty
  // state waits for the last page.
  if (items.length === 0 && !hasMore) return <Empty icon={Activity} title="No activities yet" />;

  return (
    <div className="stack">
      {items.length > 0 && (
        <ul className="posts divided">
          {items.map((activity) => (
            <ActivityPost key={activity.uri} activity={activity} ownerDid={ownerDid} />
          ))}
        </ul>
      )}
      <LoadMoreFooter error={error} hasMore={hasMore} loading={loading} onLoadMore={loadMore} />
    </div>
  );
}
