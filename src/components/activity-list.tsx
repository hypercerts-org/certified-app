"use client";

import { SquareCheckBig } from "lucide-react";
import { useCallback } from "react";
import { Empty } from "@/components/empty";
import { LoadMoreFooter } from "@/components/load-more-footer";
import type { ActivityCard, Page } from "@/lib/hypercerts/views";
import { useCursorPages } from "@/lib/use-cursor-pages";
import { ActivityPost } from "./cards";

function pageUrl(projectUri: string, cursor: string) {
  return `/api/activities?${new URLSearchParams({ cursor, project: projectUri })}`;
}

const activityKey = (activity: ActivityCard) => activity.uri;

/** A project's activities as posts (ActivityPost), with Load more. */
export function ActivityList({
  initial,
  projectUri,
  ownerDid,
}: {
  initial: Page<ActivityCard>;
  projectUri: string;
  /** Whose page this is: its own activities don't name their author. */
  ownerDid?: string;
}) {
  const nextPageUrl = useCallback((cursor: string) => pageUrl(projectUri, cursor), [projectUri]);
  const { items, hasMore, loading, error, loadMore } = useCursorPages(
    initial,
    nextPageUrl,
    activityKey,
  );

  // A project page can come back empty after filtering (collection items that
  // are not activities) while later pages still hold activities, so the empty
  // state waits for the last page.
  if (items.length === 0 && !hasMore)
    return <Empty icon={SquareCheckBig} title="No activities yet" />;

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
