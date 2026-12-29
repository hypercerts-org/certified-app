"use client";

// Scope engagement to the active viewer and fill gaps for later pages in batches.

import type { ReactNode } from "react";
import { CommentScope } from "@/components/social/comments";
import { ReactionScope } from "@/components/social/reaction-button";
import { LoadMoreFooter } from "@/components/ui/load-more-footer";
import { type EventPage, toEventBatchData } from "@/lib/query-keys";
import type { AtUri } from "@/lib/records/identifiers";

export function EventList({
  likes,
  comments = likes,
  pages,
  children,
}: {
  likes: AtUri[];
  comments?: AtUri[];
  pages: {
    pages: EventPage<unknown>[];
    hasMore: boolean;
    loading: boolean;
    error: string | null;
    loadMore: () => void;
  };
  children: ReactNode;
}) {
  const feed = toEventBatchData(...pages.pages.map((page) => page.seed));
  return (
    <ReactionScope subjects={likes} feed={feed}>
      <CommentScope subjects={comments} feed={feed}>
        <div className="stack">
          {children}
          <LoadMoreFooter
            error={pages.error}
            hasMore={pages.hasMore}
            loading={pages.loading}
            onLoadMore={pages.loadMore}
          />
        </div>
      </CommentScope>
    </ReactionScope>
  );
}
