"use client";

// Comment counts, inline expandable comment threads for feed/timeline posts,
// and a standalone Comments section for Project and Activity overview pages.

import {
  Avatar,
  Button,
  Card,
  ErrorMessage,
  Heading,
  IdentityLink,
  ResponsiveDialog,
  Skeleton,
  Text,
  Tooltip,
} from "@hypercerts-org/ui-react";
import { MessageCircle, Trash } from "@hypercerts-org/ui-react/icons";
import { type InfiniteData, useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from "react";
import { toast } from "sonner";
import * as commentActions from "@/actions/comment";
import { toAvatarProps, toIdentityProps } from "@/components/accounts/actor";
import { getSkeletonKeys } from "@/components/records/cards";
import { IntentLink } from "@/components/ui/intent-link";
import { useSubjectBatches } from "@/hooks/use-subject-batches";
import { formatCount } from "@/lib/format";
import { getActorHref } from "@/lib/navigation/routes";
import {
  type CommentsBatchResponse,
  type FeedBatchData,
  getCommentsBatchQueryOptions,
  getCommentThreadQueryOptions,
  queryKeys,
} from "@/lib/query-keys";
import type { CommentItem } from "@/lib/records/comments";
import type { AtUri, Did } from "@/lib/records/identifiers";
import { getSignInHref } from "@/lib/records/validate";
import type { Page } from "@/server/hypercerts/views";

/** Loaded for those who can comment: readers don't need a form. */
const CommentComposer = dynamic(() => import("./comment-composer"), { ssr: false });

type CommentScopeValue = {
  stateOf: (subject: AtUri) => {
    actor: Did | null | undefined;
    count: number | undefined;
    loadFailed: boolean;
  };
  isOpen: (subject: AtUri) => boolean;
  toggle: (subject: AtUri) => void;
  adjustCount: (subject: AtUri, delta: number) => void;
  retry: () => void;
};

const CommentScopeContext = createContext<CommentScopeValue | null>(null);

// upstream: feed-counts
/**
 * Batches comment counts and acting-as viewer DID for every `subjects` AT-URI
 * rendered inside a timeline or feed through TanStack Query.
 */
export function CommentScope({
  subjects,
  children,
  feed,
}: {
  subjects: AtUri[];
  children: ReactNode;
  feed?: FeedBatchData;
}) {
  const queryClient = useQueryClient();
  const [openSubjects, setOpenSubjects] = useState<Set<string>>(() => new Set());
  const resultOf = useSubjectBatches(subjects, (batch) =>
    getCommentsBatchQueryOptions(batch, feed),
  );

  const stateOf = useCallback(
    (subject: AtUri) => {
      const result = resultOf(subject);
      if (!result) return { actor: undefined, count: undefined, loadFailed: false };
      if (result.data !== undefined) {
        return {
          actor: result.data.actor,
          count: result.data.counts[subject] ?? 0,
          loadFailed: false,
        };
      }
      return { actor: undefined, count: undefined, loadFailed: result.isError };
    },
    [resultOf],
  );

  const isOpen = useCallback((subject: AtUri) => openSubjects.has(subject), [openSubjects]);

  const toggle = useCallback((subject: AtUri) => {
    setOpenSubjects((prev) => {
      const next = new Set(prev);
      if (next.has(subject)) next.delete(subject);
      else next.add(subject);
      return next;
    });
  }, []);

  const adjustCount = useCallback(
    (subject: AtUri, delta: number) => {
      queryClient.setQueriesData<CommentsBatchResponse>(
        { queryKey: queryKeys.commentsAll },
        (previous) => {
          if (!previous?.counts || !(subject in previous.counts)) return previous;
          return {
            ...previous,
            counts: {
              ...previous.counts,
              [subject]: Math.max(0, (previous.counts[subject] ?? 0) + delta),
            },
          };
        },
      );
    },
    [queryClient],
  );

  const retry = useCallback(() => {
    void queryClient.refetchQueries({ queryKey: queryKeys.commentsAll });
  }, [queryClient]);

  const value = useMemo(
    () => ({ stateOf, isOpen, toggle, adjustCount, retry }),
    [stateOf, isOpen, toggle, adjustCount, retry],
  );

  return <CommentScopeContext value={value}>{children}</CommentScopeContext>;
}

/** Compact Comment toggle button inside a `<CommentScope>` timeline/feed post. */
export function PostCommentButton({ subject }: { subject: AtUri }) {
  const commentScope = useContext(CommentScopeContext);
  const state = commentScope?.stateOf(subject);
  const open = commentScope?.isOpen(subject) ?? false;
  const count = state?.count ?? 0;
  const countText = count > 0 ? formatCount(count) : null;
  const label = open ? "Hide comments" : "Comments";

  return (
    <Tooltip content={label}>
      <button
        type="button"
        className="post-like-button"
        aria-expanded={open}
        aria-label={countText ? `${label} (${countText})` : label}
        onClick={() => commentScope?.toggle(subject)}
      >
        <MessageCircle size={15} strokeWidth={1.75} aria-hidden />
        {countText && <span>{countText}</span>}
      </button>
    </Tooltip>
  );
}

function CommentRow({
  comment,
  canDelete,
  onDelete,
}: {
  comment: CommentItem;
  canDelete: boolean;
  onDelete: (comment: CommentItem) => void;
}) {
  return (
    <li className="comment-row">
      <IntentLink
        href={getActorHref(comment.author)}
        className="comment-avatar"
        tabIndex={-1}
        aria-hidden
      >
        <Avatar {...toAvatarProps(comment.author)} size="sm" />
      </IntentLink>
      <div className="comment-body">
        <div className="comment-meta">
          <IdentityLink
            {...toIdentityProps(comment.author)}
            href={getActorHref(comment.author)}
            avatar={false}
            className="post-name"
          />
          {comment.dateLabel && <span className="post-date">{comment.dateLabel}</span>}
          {canDelete && (
            <button
              type="button"
              className="comment-delete-button"
              aria-label="Delete comment"
              onClick={() => onDelete(comment)}
            >
              <Trash size={13} aria-hidden />
            </button>
          )}
        </div>
        <Text size="body-sm" className="prewrap comment-text" dir="auto">
          {comment.text}
        </Text>
      </div>
    </li>
  );
}

function CommentThread({
  subject,
  actor,
  loadFailed = false,
  onRetryLoad,
  onCountChange,
}: {
  subject: AtUri;
  actor: Did | null | undefined;
  loadFailed?: boolean;
  onRetryLoad?: () => void;
  onCountChange?: (delta: number) => void;
}) {
  const pathname = usePathname() ?? "/";
  const queryClient = useQueryClient();
  const [deleteTarget, setDeleteTarget] = useState<CommentItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  const threadKey = queryKeys.commentThread(subject);
  const query = useInfiniteQuery(getCommentThreadQueryOptions(subject));

  const comments = useMemo(() => {
    const seen = new Set<string>();
    const comments: CommentItem[] = [];
    for (const page of query.data?.pages ?? []) {
      for (const item of page.items) {
        if (seen.has(item.uri)) continue;
        seen.add(item.uri);
        comments.push(item);
      }
    }
    return comments;
  }, [query.data]);

  const showPosted = (comment: CommentItem) => {
    queryClient.setQueryData<InfiniteData<Page<CommentItem>>>(threadKey, (prev) => {
      if (!prev || prev.pages.length === 0) {
        return { pages: [{ items: [comment], cursor: null }], pageParams: [undefined] };
      }
      const [first, ...rest] = prev.pages;
      return { ...prev, pages: [{ ...first, items: [comment, ...first.items] }, ...rest] };
    });
    onCountChange?.(1);
  };

  const handleDelete = async () => {
    if (!deleteTarget || deleting) return;
    const target = deleteTarget;
    setDeleting(true);
    try {
      const result = await commentActions
        .deleteComment({ commentUri: target.uri, subject })
        .catch(() => ({
          ok: false as const,
          reason: "unknown" as const,
          message: "We couldn't confirm whether the comment was deleted. Reload to check.",
        }));
      if (!result.ok) {
        toast.error(result.message);
        return;
      }
      setDeleteTarget(null);
      queryClient.setQueryData<InfiniteData<Page<CommentItem>>>(threadKey, (prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          pages: prev.pages.map((page) => ({
            ...page,
            items: page.items.filter((item) => item.uri !== target.uri),
          })),
        };
      });
      onCountChange?.(-1);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="comment-thread">
      {actor ? (
        <CommentComposer repo={actor} subject={subject} onPosted={showPosted} />
      ) : actor === null ? (
        <Text size="body-sm" tone="muted">
          <IntentLink href={getSignInHref(pathname)} className="post-name">
            Sign in
          </IntentLink>{" "}
          to join the conversation.
        </Text>
      ) : loadFailed ? (
        <div className="comment-status">
          <Text size="body-sm" tone="muted">
            Couldn&apos;t check sign-in status for commenting.
          </Text>
          {onRetryLoad && (
            <Button variant="secondary" size="sm" onClick={onRetryLoad}>
              Try again
            </Button>
          )}
        </div>
      ) : null}

      {query.isPending ? (
        <div className="stack" aria-hidden>
          {getSkeletonKeys(2).map((slot) => (
            <Skeleton key={slot} variant="line" />
          ))}
        </div>
      ) : query.isError && comments.length === 0 ? (
        <div className="comment-status">
          <Text size="body-sm" tone="muted">
            Couldn&apos;t load comments right now.
          </Text>
          <Button variant="secondary" size="sm" onClick={() => void query.refetch()}>
            Try again
          </Button>
        </div>
      ) : comments.length === 0 ? (
        <Text size="body-sm" tone="muted">
          No comments yet.
        </Text>
      ) : (
        <>
          <ul className="comment-list">
            {comments.map((comment) => (
              <CommentRow
                key={comment.uri}
                comment={comment}
                canDelete={Boolean(actor && comment.author.did === actor)}
                onDelete={setDeleteTarget}
              />
            ))}
          </ul>
          {query.isFetchNextPageError && (
            <ErrorMessage live>Couldn&apos;t load earlier comments. Try again.</ErrorMessage>
          )}
          {query.hasNextPage && (
            <div>
              <Button
                variant="ghost"
                size="sm"
                loading={query.isFetchingNextPage}
                onClick={() => void query.fetchNextPage()}
              >
                Load earlier comments
              </Button>
            </div>
          )}
        </>
      )}

      <ResponsiveDialog
        open={deleteTarget !== null}
        onClose={() => {
          if (!deleting) setDeleteTarget(null);
        }}
        title="Delete this comment?"
        description="This comment will be removed from your repository. This can't be undone."
        size="sm"
        footer={
          <>
            <Button variant="secondary" disabled={deleting} onClick={() => setDeleteTarget(null)}>
              Cancel
            </Button>
            <Button variant="destructive" loading={deleting} onClick={() => void handleDelete()}>
              Delete comment
            </Button>
          </>
        }
      />
    </div>
  );
}

/** Inline expandable comment thread rendered in a `<Post>` footer inside `<CommentScope>`. */
export function PostCommentThread({ subject }: { subject: AtUri }) {
  const commentScope = useContext(CommentScopeContext);
  if (!commentScope?.isOpen(subject)) return null;
  const state = commentScope.stateOf(subject);
  return (
    <div className="post-comments-drawer">
      <CommentThread
        subject={subject}
        actor={state.actor}
        loadFailed={state.loadFailed}
        onRetryLoad={commentScope.retry}
        onCountChange={(delta) => commentScope.adjustCount(subject, delta)}
      />
    </div>
  );
}

/** Standalone comments panel for a Project or Activity overview page. */
export function RecordComments({ subject }: { subject: AtUri }) {
  const subjects = useMemo(() => [subject], [subject]);
  return (
    <CommentScope subjects={subjects}>
      <RecordCommentsCard subject={subject} />
    </CommentScope>
  );
}

/** Skeleton matching RecordCommentsCard while a project or activity's comments load. */
export function RecordCommentsSkeleton() {
  return (
    <Card variant="panel" className="record-comments-card">
      <div className="record-comments-head">
        <Heading level={2} size="heading">
          Comments
        </Heading>
      </div>
      <div className="comment-thread-skeleton" aria-hidden>
        {getSkeletonKeys(3).map((slot) => (
          <div key={slot} className="comment-skeleton-row">
            <Skeleton variant="box" className="comment-skeleton-avatar" />
            <div className="comment-skeleton-copy">
              <Skeleton variant="text" lines={2} />
            </div>
          </div>
        ))}
      </div>
    </Card>
  );
}

function RecordCommentsCard({ subject }: { subject: AtUri }) {
  const commentScope = useContext(CommentScopeContext);
  const state = commentScope?.stateOf(subject);
  const count = state?.count ?? 0;

  return (
    <Card variant="panel" className="record-comments-card">
      <div className="record-comments-head">
        <Heading level={2} size="heading">
          Comments{count > 0 ? ` (${formatCount(count)})` : ""}
        </Heading>
      </div>
      <CommentThread
        subject={subject}
        actor={state?.actor}
        loadFailed={state?.loadFailed}
        onRetryLoad={commentScope?.retry}
        onCountChange={(delta) => commentScope?.adjustCount(subject, delta)}
      />
    </Card>
  );
}
