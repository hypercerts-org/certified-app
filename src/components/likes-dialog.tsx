"use client";

// Dialogs listing the accounts that liked (`app.certified.feed.getLikes`) or
// reposted (`app.certified.feed.getReposts`) a record, fetched lazily on open
// through TanStack Query.

import {
  Avatar,
  Button,
  ErrorMessage,
  ResponsiveDialog,
  Skeleton,
  Text,
} from "@hypercerts-org/ui-react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { ChevronRight, Heart, Repeat2, Users } from "lucide-react";
import { useMemo, useState } from "react";
import { avatarOf } from "@/components/actor";
import { skeletonSlots } from "@/components/cards";
import { IntentLink } from "@/components/intent-link";
import { formatCount, nameOf } from "@/lib/format";
import type { ActorCard } from "@/lib/hypercerts/views";
import { likesListQuery, projectFollowersListQuery, repostsListQuery } from "@/lib/query-keys";
import { actorHref } from "@/lib/routes";

function ReactionActorsDialog({
  kind,
  open,
  onClose,
  subject,
  initialCount,
}: {
  kind: "likes" | "reposts" | "followers";
  open: boolean;
  onClose: () => void;
  subject: string;
  initialCount?: number;
}) {
  const queryOptions =
    kind === "likes"
      ? likesListQuery(subject)
      : kind === "reposts"
        ? repostsListQuery(subject)
        : projectFollowersListQuery(subject);
  const query = useInfiniteQuery({
    ...queryOptions,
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

  const firstPage = query.data?.pages[0];
  const total =
    firstPage && "total" in firstPage && typeof firstPage.total === "number"
      ? firstPage.total
      : initialCount;
  const description =
    total && total > 0
      ? `${formatCount(total)} ${total === 1 ? "account" : "accounts"}`
      : undefined;

  const EmptyIcon = kind === "likes" ? Heart : kind === "reposts" ? Repeat2 : Users;
  const noun = kind === "likes" ? "likes" : kind === "reposts" ? "reposts" : "followers";
  const title = kind === "likes" ? "Liked by" : kind === "reposts" ? "Reposted by" : "Followers";

  return (
    <ResponsiveDialog
      open={open}
      onClose={onClose}
      title={title}
      description={description}
      size="sm"
    >
      {query.isPending ? (
        <>
          <span className="visually-hidden" role="status">
            Loading {noun}…
          </span>
          <ul className="likes-dialog-list" aria-hidden>
            {skeletonSlots(3).map((slot) => (
              <li key={slot} className="likes-dialog-skeleton-row">
                <Skeleton variant="circle" className="likes-dialog-avatar-skeleton" />
                <div className="likes-dialog-text-skeleton">
                  <Skeleton variant="line" />
                  <Skeleton variant="line" className="skeleton-card-meta" />
                </div>
              </li>
            ))}
          </ul>
        </>
      ) : query.isError ? (
        <div className="likes-dialog-state">
          <Text size="body-sm" tone="muted">
            Couldn&apos;t load {noun} right now.
          </Text>
          <Button variant="secondary" size="sm" onClick={() => void query.refetch()}>
            Try again
          </Button>
        </div>
      ) : actors.length === 0 ? (
        <div className="likes-dialog-state">
          <EmptyIcon size={18} strokeWidth={1.5} className="likes-dialog-empty-icon" aria-hidden />
          <Text size="body-sm" tone="muted">
            No {noun} yet.
          </Text>
        </div>
      ) : (
        <div className="likes-dialog-body">
          <ul className="likes-dialog-list divided">
            {actors.map((actor) => {
              const displayName = nameOf(actor);
              const handle = actor.handle ? `@${actor.handle}` : null;
              return (
                <li key={actor.did} className="likes-dialog-row">
                  <IntentLink
                    href={actorHref(actor)}
                    className="likes-dialog-link"
                    onClick={onClose}
                  >
                    <Avatar {...avatarOf(actor)} size="sm" />
                    <span className="likes-dialog-text">
                      <span className="likes-dialog-name" dir="auto">
                        {displayName}
                      </span>
                      {handle && displayName !== handle && (
                        <span className="likes-dialog-handle">{handle}</span>
                      )}
                    </span>
                    <ChevronRight size={15} className="likes-dialog-chevron" aria-hidden />
                  </IntentLink>
                </li>
              );
            })}
          </ul>
          {query.isFetchNextPageError && (
            <ErrorMessage live>Couldn&apos;t load more {noun}. Try again.</ErrorMessage>
          )}
          {query.hasNextPage && (
            <div className="likes-dialog-more">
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

export function LikesDialog({
  open,
  onClose,
  subject,
}: {
  open: boolean;
  onClose: () => void;
  subject: string;
}) {
  return <ReactionActorsDialog kind="likes" open={open} onClose={onClose} subject={subject} />;
}

export function RepostsDialog({
  open,
  onClose,
  subject,
}: {
  open: boolean;
  onClose: () => void;
  subject: string;
}) {
  return <ReactionActorsDialog kind="reposts" open={open} onClose={onClose} subject={subject} />;
}

/** Clickable follower count on a project header that opens the Followers dialog. */
export function ProjectFollowersButton({ uri, count }: { uri: string; count: number }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="project-followers-trigger" onClick={() => setOpen(true)}>
        {formatCount(count)} {count === 1 ? "follower" : "followers"}
      </button>
      <ReactionActorsDialog
        kind="followers"
        open={open}
        onClose={() => setOpen(false)}
        subject={uri}
        initialCount={count}
      />
    </>
  );
}
