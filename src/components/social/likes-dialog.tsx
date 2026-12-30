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
import { ChevronRight, Heart, Repeat, Users } from "@hypercerts-org/ui-react/icons";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { toAvatarProps } from "@/components/accounts/actor";
import { getSkeletonKeys } from "@/components/records/cards";
import { IntentLink } from "@/components/ui/intent-link";
import { formatCount, getActorName, getPluralForm } from "@/lib/format";
import { getActorHref } from "@/lib/navigation/routes";
import { getProjectFollowersListQueryOptions, getReactorsListQueryOptions } from "@/lib/query-keys";
import type { AtUri } from "@/lib/records/identifiers";
import type { ReactionKind } from "@/lib/records/reactions";
import type { ActorCard } from "@/server/hypercerts/views";

const LABELS = {
  like: { Icon: Heart, noun: "likes", title: "Liked by" },
  repost: { Icon: Repeat, noun: "reposts", title: "Reposted by" },
  followers: { Icon: Users, noun: "followers", title: "Followers" },
};

function ReactionActorsDialog({
  kind,
  open,
  onClose,
  subject,
  initialCount,
}: {
  kind: ReactionKind | "followers";
  open: boolean;
  onClose: () => void;
  subject: AtUri;
  initialCount?: number;
}) {
  const queryOptions =
    kind === "followers"
      ? getProjectFollowersListQueryOptions(subject)
      : getReactorsListQueryOptions(subject, kind);
  const query = useInfiniteQuery({
    ...queryOptions,
    enabled: open,
  });

  const actors = useMemo(() => {
    const seen = new Set<string>();
    const actors: ActorCard[] = [];
    for (const page of query.data?.pages ?? []) {
      for (const actor of page.items) {
        if (seen.has(actor.did)) continue;
        seen.add(actor.did);
        actors.push(actor);
      }
    }
    return actors;
  }, [query.data]);

  const firstPage = query.data?.pages[0];
  const total =
    firstPage && "total" in firstPage && typeof firstPage.total === "number"
      ? firstPage.total
      : initialCount;
  const description = total && total > 0 ? formatCount(total, "account", "accounts") : undefined;

  const { Icon: EmptyIcon, noun, title } = LABELS[kind];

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
            {getSkeletonKeys(3).map((slot) => (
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
      ) : query.isError && actors.length === 0 ? (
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
              const displayName = getActorName(actor);
              const handle = actor.handle ? `@${actor.handle}` : null;
              return (
                <li key={actor.did} className="likes-dialog-row">
                  <IntentLink
                    href={getActorHref(actor)}
                    className="likes-dialog-link"
                    onClick={onClose}
                  >
                    <Avatar {...toAvatarProps(actor)} size="sm" />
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

/** The accounts that liked or reposted `subject`. */
export function ReactorsDialog({
  kind,
  open,
  onClose,
  subject,
}: {
  kind: ReactionKind;
  open: boolean;
  onClose: () => void;
  subject: AtUri;
}) {
  return <ReactionActorsDialog kind={kind} open={open} onClose={onClose} subject={subject} />;
}

/** Clickable follower count on a project header that opens the Followers dialog. */
export function ProjectFollowersButton({ uri, count }: { uri: AtUri; count: number }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="project-followers-trigger" onClick={() => setOpen(true)}>
        {formatCount(count)} {getPluralForm(count, "follower", "followers")}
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
