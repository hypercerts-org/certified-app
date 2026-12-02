"use client";

// Dialog listing the accounts that liked a record (`app.certified.feed.getLikes`),
// fetched lazily on open through TanStack Query (`likesListQuery`).

import {
  Button,
  ErrorMessage,
  IdentityRow,
  ResponsiveDialog,
  Skeleton,
  Text,
} from "@hypercerts-org/ui-react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { identityOf } from "@/components/actor";
import { skeletonSlots } from "@/components/cards";
import { formatCount, nameOf } from "@/lib/format";
import type { ActorCard } from "@/lib/hypercerts/views";
import { likesListQuery } from "@/lib/query-keys";
import { actorHref } from "@/lib/routes";

export function LikesDialog({
  open,
  onClose,
  subject,
}: {
  open: boolean;
  onClose: () => void;
  subject: string;
}) {
  const query = useInfiniteQuery({
    ...likesListQuery(subject),
    enabled: open,
  });

  const actors = useMemo(() => {
    const seen = new Set<string>();
    const out: ActorCard[] = [];
    for (const page of query.data?.pages ?? []) {
      for (const actor of page.items) {
        if (seen.has(actor.did)) continue;
        seen.add(actor.did);
        out.push(actor);
      }
    }
    return out;
  }, [query.data]);

  const total = query.data?.pages[0]?.total;
  const title = total && total > 0 ? `Liked by (${formatCount(total)})` : "Liked by";

  return (
    <ResponsiveDialog
      open={open}
      onClose={onClose}
      title={title}
      size="sm"
      footer={
        <Button variant="secondary" onClick={onClose}>
          Close
        </Button>
      }
    >
      {query.isPending ? (
        <ul className="likes-dialog-list" aria-hidden>
          {skeletonSlots(4).map((slot) => (
            <li key={slot} className="likes-dialog-skeleton-row">
              <Skeleton variant="circle" className="likes-dialog-avatar-skeleton" />
              <div className="likes-dialog-text-skeleton">
                <Skeleton variant="line" />
                <Skeleton variant="line" className="skeleton-card-meta" />
              </div>
            </li>
          ))}
        </ul>
      ) : query.isError ? (
        <div className="comment-status">
          <Text size="body-sm" tone="muted">
            Couldn&apos;t load likes right now.
          </Text>
          <Button variant="secondary" size="sm" onClick={() => void query.refetch()}>
            Try again
          </Button>
        </div>
      ) : actors.length === 0 ? (
        <Text size="body-sm" tone="muted">
          No likes yet.
        </Text>
      ) : (
        <div className="stack">
          <ul className="likes-dialog-list divided">
            {actors.map((actor) => {
              const handle = actor.handle ? `@${actor.handle}` : null;
              return (
                <li key={actor.did} className="likes-dialog-row">
                  <IdentityRow
                    {...identityOf(actor)}
                    href={actorHref(actor)}
                    secondary={handle && nameOf(actor) !== handle ? handle : undefined}
                  />
                </li>
              );
            })}
          </ul>
          {query.isFetchNextPageError && (
            <ErrorMessage live>Couldn&apos;t load more likes. Try again.</ErrorMessage>
          )}
          {query.hasNextPage && (
            <div>
              <Button
                variant="secondary"
                size="sm"
                loading={query.isFetchingNextPage}
                onClick={() => void query.fetchNextPage()}
              >
                Load more
              </Button>
            </div>
          )}
        </div>
      )}
    </ResponsiveDialog>
  );
}
