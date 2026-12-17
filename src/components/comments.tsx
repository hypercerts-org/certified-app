"use client";

// Comment counts, inline expandable comment threads for feed/timeline posts,
// and a standalone Comments section for Project and Activity overview pages.

import {
  Avatar,
  Button,
  Card,
  CharacterCount,
  ErrorMessage,
  Heading,
  IdentityLink,
  ResponsiveDialog,
  Skeleton,
  Text,
  Textarea,
  Tooltip,
} from "@hypercerts-org/ui-react";
import {
  type InfiniteData,
  useInfiniteQuery,
  useQueries,
  useQueryClient,
} from "@tanstack/react-query";
import { usePathname } from "next/navigation";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { toast } from "sonner";
import { avatarOf, identityOf } from "@/components/actor";
import { skeletonSlots } from "@/components/cards";
import { MessageCircle, Trash } from "@/components/icons";
import { IntentLink } from "@/components/intent-link";
import { type CommentItem, commentDraftProblem, MAX_COMMENT_LENGTH } from "@/lib/comments";
import { formatCount } from "@/lib/format";
import * as commentActions from "@/lib/hypercerts/comment-actions";
import type { Page } from "@/lib/hypercerts/views";
import {
  type CommentsBatchResponse,
  chunkNewSubjects,
  commentsBatchQuery,
  commentThreadQuery,
  queryKeys,
} from "@/lib/query-keys";
import { actorHref } from "@/lib/routes";
import { signInHref } from "@/lib/validate";

type CommentScopeValue = {
  stateOf: (subject: string) => {
    actor: string | null | undefined;
    count: number | undefined;
    loadFailed: boolean;
  };
  isOpen: (subject: string) => boolean;
  toggle: (subject: string) => void;
  adjustCount: (subject: string, delta: number) => void;
  retry: () => void;
};

const CommentScopeContext = createContext<CommentScopeValue | null>(null);

// upstream: feed-counts
/**
 * Batches comment counts and acting-as viewer DID for every `subjects` AT-URI
 * rendered inside a timeline or feed through TanStack Query.
 */
export function CommentScope({ subjects, children }: { subjects: string[]; children: ReactNode }) {
  const queryClient = useQueryClient();
  const [batches, setBatches] = useState<string[][]>(() => chunkNewSubjects(subjects, new Set()));
  const [openSubjects, setOpenSubjects] = useState<Set<string>>(() => new Set());

  const seen = useMemo(() => new Set(batches.flat()), [batches]);
  const extra = useMemo(() => chunkNewSubjects(subjects, seen), [subjects, seen]);
  const activeBatches = useMemo(
    () => (extra.length > 0 ? [...batches, ...extra] : batches),
    [batches, extra],
  );
  useEffect(() => {
    if (extra.length === 0) return;
    setBatches((prev) => {
      const added = chunkNewSubjects(subjects, new Set(prev.flat()));
      return added.length > 0 ? [...prev, ...added] : prev;
    });
  }, [subjects, extra.length]);

  const results = useQueries({
    queries: activeBatches.map((batch) => commentsBatchQuery(batch)),
  });

  const subjectBatch = useMemo(() => {
    const map = new Map<string, number>();
    activeBatches.forEach((batch, i) => {
      for (const s of batch) map.set(s, i);
    });
    return map;
  }, [activeBatches]);

  const stateOf = useCallback(
    (subject: string) => {
      const idx = subjectBatch.get(subject);
      const res = idx === undefined ? undefined : results[idx];
      if (!res) return { actor: undefined, count: undefined, loadFailed: false };
      if (res.data !== undefined) {
        return {
          actor: res.data.actor,
          count: res.data.counts[subject] ?? 0,
          loadFailed: false,
        };
      }
      return { actor: undefined, count: undefined, loadFailed: res.isError };
    },
    [subjectBatch, results],
  );

  const isOpen = useCallback((subject: string) => openSubjects.has(subject), [openSubjects]);

  const toggle = useCallback((subject: string) => {
    setOpenSubjects((prev) => {
      const next = new Set(prev);
      if (next.has(subject)) next.delete(subject);
      else next.add(subject);
      return next;
    });
  }, []);

  const adjustCount = useCallback(
    (subject: string, delta: number) => {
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
export function PostCommentButton({ subject }: { subject: string }) {
  const ctx = useContext(CommentScopeContext);
  const state = ctx?.stateOf(subject);
  const open = ctx?.isOpen(subject) ?? false;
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
        onClick={() => ctx?.toggle(subject)}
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
        href={actorHref(comment.author)}
        className="comment-avatar"
        tabIndex={-1}
        aria-hidden
      >
        <Avatar {...avatarOf(comment.author)} size="sm" />
      </IntentLink>
      <div className="comment-body">
        <div className="comment-meta">
          <IdentityLink
            {...identityOf(comment.author)}
            href={actorHref(comment.author)}
            avatar={false}
            className="post-name"
          />
          {comment.date && <span className="post-date">{comment.date}</span>}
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
  subject: string;
  actor: string | null | undefined;
  loadFailed?: boolean;
  onRetryLoad?: () => void;
  onCountChange?: (delta: number) => void;
}) {
  const pathname = usePathname() ?? "/";
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState("");
  const [posting, setPosting] = useState(false);
  const [postError, setPostError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<CommentItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  const threadKey = queryKeys.commentThread(subject);
  const query = useInfiniteQuery(commentThreadQuery(subject));

  const comments = useMemo(() => {
    const seen = new Set<string>();
    const out: CommentItem[] = [];
    for (const page of query.data?.pages ?? []) {
      for (const item of page.items) {
        if (seen.has(item.uri)) continue;
        seen.add(item.uri);
        out.push(item);
      }
    }
    return out;
  }, [query.data]);

  const handlePost = async () => {
    if (!actor || posting) return;
    const problem = commentDraftProblem(draft);
    if (problem === "empty") {
      setPostError("Write a comment first.");
      return;
    }
    if (problem === "too-long") {
      setPostError(`Comments can be at most ${MAX_COMMENT_LENGTH} characters.`);
      return;
    }

    setPosting(true);
    setPostError(null);
    try {
      const res = await commentActions
        .postComment({ repo: actor, subject, text: draft })
        .catch(() => ({
          ok: false as const,
          reason: "unknown" as const,
          message: "We couldn't confirm whether the comment was posted. Reload to check.",
        }));
      if (!res.ok) {
        setPostError(res.message);
        return;
      }
      setDraft("");
      queryClient.setQueryData<InfiniteData<Page<CommentItem>>>(threadKey, (prev) => {
        if (!prev || prev.pages.length === 0) {
          return {
            pages: [{ items: [res.comment], cursor: null }],
            pageParams: [undefined],
          };
        }
        const [first, ...rest] = prev.pages;
        return {
          ...prev,
          pages: [{ ...first, items: [res.comment, ...first.items] }, ...rest],
        };
      });
      onCountChange?.(1);
    } finally {
      setPosting(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget || deleting) return;
    const target = deleteTarget;
    setDeleting(true);
    try {
      const res = await commentActions
        .deleteComment({ commentUri: target.uri, subject })
        .catch(() => ({
          ok: false as const,
          reason: "unknown" as const,
          message: "We couldn't confirm whether the comment was deleted. Reload to check.",
        }));
      if (!res.ok) {
        toast.error(res.message);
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
        <form
          className="comment-composer"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            void handlePost();
          }}
        >
          <Textarea
            value={draft}
            onChange={(event) => {
              setDraft(event.currentTarget.value);
              if (postError) setPostError(null);
            }}
            placeholder="Add a comment…"
            aria-label="Add a comment"
            rows={2}
            disabled={posting}
          />
          <div className="comment-composer-bar">
            <CharacterCount value={draft} max={MAX_COMMENT_LENGTH} />
            <Button type="submit" variant="primary" size="sm" loading={posting}>
              Comment
            </Button>
          </div>
          {postError && <ErrorMessage live>{postError}</ErrorMessage>}
        </form>
      ) : actor === null ? (
        <Text size="body-sm" tone="muted">
          <IntentLink href={signInHref(pathname)} className="post-name">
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
          {skeletonSlots(2).map((slot) => (
            <Skeleton key={slot} variant="line" />
          ))}
        </div>
      ) : query.isError ? (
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
export function PostCommentThread({ subject }: { subject: string }) {
  const ctx = useContext(CommentScopeContext);
  if (!ctx?.isOpen(subject)) return null;
  const state = ctx.stateOf(subject);
  return (
    <div className="post-comments-drawer">
      <CommentThread
        subject={subject}
        actor={state.actor}
        loadFailed={state.loadFailed}
        onRetryLoad={ctx.retry}
        onCountChange={(delta) => ctx.adjustCount(subject, delta)}
      />
    </div>
  );
}

/** Standalone comments panel for a Project or Activity overview page. */
export function RecordComments({ subject }: { subject: string }) {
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
        {skeletonSlots(3).map((slot) => (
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

function RecordCommentsCard({ subject }: { subject: string }) {
  const ctx = useContext(CommentScopeContext);
  const state = ctx?.stateOf(subject);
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
        onRetryLoad={ctx?.retry}
        onCountChange={(delta) => ctx?.adjustCount(subject, delta)}
      />
    </Card>
  );
}
