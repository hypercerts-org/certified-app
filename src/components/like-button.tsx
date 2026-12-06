"use client";

// Like button + batched timeline scope (`LikeScope`) backed by
// `@hypercerts-org/sdk/social` (`likeRecord` / `unlikeRecord`),
// `/api/likes`, and TanStack Query (`likesBatchQuery`).

import { Button } from "@hypercerts-org/ui-react";
import { useQueries, useQueryClient } from "@tanstack/react-query";
import { Heart } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useOptimistic,
  useState,
  useTransition,
} from "react";
import { toast } from "sonner";
import { LikesDialog } from "@/components/likes-dialog";
import { formatCount } from "@/lib/format";
import * as likeActions from "@/lib/hypercerts/like-actions";
import {
  chunkNewSubjects,
  type LikeEntry,
  type LikesBatchResponse,
  likesBatchQuery,
  queryKeys,
} from "@/lib/query-keys";
import { signInHref } from "@/lib/validate";

export type { LikeEntry };

const lost = (action: "like" | "unlike") =>
  ({
    ok: false,
    message:
      action === "like"
        ? "We couldn't confirm the like. Reload to check."
        : "We couldn't confirm removing the like. Reload to check.",
  }) as const;

/**
 * Interactive Like button for any AT Protocol record (`subject` AT-URI).
 *
 * - `variant="header"`: secondary `sm` button in Activity/Project page headers.
 * - `variant="post"`: compact quiet button in timeline/feed post footers.
 */
export function LikeButton({
  subject,
  path,
  actor,
  initialCount,
  initialLikeUri,
  variant = "header",
  onSync,
  loadFailed = false,
  onRetryLoad,
}: {
  subject: string;
  /** Return path if a signed-out visitor clicks Like. */
  path?: string;
  /** Acting account DID, `null` when signed out, or `undefined` while still hydrating. */
  actor: string | null | undefined;
  initialCount: number;
  initialLikeUri: string | null;
  variant?: "header" | "post";
  /** Optional callback to keep a parent `LikeScope` cache in sync after toggle. */
  onSync?: (subject: string, next: LikeEntry) => void;
  /** True when batch hydration failed, so clicking retries instead of staying stuck disabled. */
  loadFailed?: boolean;
  onRetryLoad?: () => void;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const queryClient = useQueryClient();
  const returnPath = path ?? pathname ?? "/";
  const [likesOpen, setLikesOpen] = useState(false);

  // Local write override tied to the prop pair it started from, so refreshed
  // server/batch props or actor switches automatically replace stale state.
  const [override, setOverride] = useState<{
    baseCount: number;
    baseLikeUri: string | null;
    entry: LikeEntry;
  } | null>(null);
  const committed: LikeEntry =
    override && override.baseCount === initialCount && override.baseLikeUri === initialLikeUri
      ? override.entry
      : { count: initialCount, likeUri: initialLikeUri };

  const [optimistic, setOptimistic] = useOptimistic(committed);
  const [pending, startTransition] = useTransition();

  const liked = optimistic.likeUri !== null;
  const hydrating = actor === undefined && !loadFailed;

  const toggle = () => {
    if (hydrating || pending) return;
    if (actor === undefined && loadFailed) {
      toast.error("Couldn't load likes right now. Retrying…");
      onRetryLoad?.();
      return;
    }
    if (actor === null || actor === undefined) {
      router.push(signInHref(returnPath));
      return;
    }

    const before = committed;
    const baseCount = initialCount;
    const baseLikeUri = initialLikeUri;
    const nextLiked = before.likeUri === null;
    const nextOptimistic: LikeEntry = {
      count: Math.max(0, before.count + (nextLiked ? 1 : -1)),
      likeUri: nextLiked ? "pending" : null,
    };

    startTransition(async () => {
      setOptimistic(nextOptimistic);
      const result = nextLiked
        ? await likeActions.likeRecord({ repo: actor, subject }).catch(() => lost("like"))
        : await likeActions
            .unlikeRecord({
              repo: actor,
              subject,
              uris: before.likeUri && before.likeUri !== "pending" ? [before.likeUri] : [],
            })
            .catch(() => lost("unlike"));

      if (!result.ok) {
        toast.error(result.message);
        return;
      }

      const settled: LikeEntry = {
        count: nextOptimistic.count,
        likeUri: result.likeUri,
      };
      setOverride({ baseCount, baseLikeUri, entry: settled });
      onSync?.(subject, settled);
      void queryClient.invalidateQueries({ queryKey: queryKeys.likesList(subject) });
    });
  };

  const countText = optimistic.count > 0 ? formatCount(optimistic.count) : null;
  const label = liked ? "Unlike" : "Like";
  const likesCountLabel =
    optimistic.count === 1 ? "View 1 like" : `View ${formatCount(optimistic.count)} likes`;

  if (variant === "post") {
    return (
      <>
        <span className="post-like-group">
          <button
            type="button"
            className="post-like-button"
            aria-pressed={liked}
            aria-label={label}
            data-tooltip={label}
            disabled={pending || hydrating}
            onClick={toggle}
          >
            <Heart
              size={15}
              strokeWidth={1.75}
              aria-hidden
              className={liked ? "like-heart like-heart--on" : "like-heart"}
            />
          </button>
          {countText && (
            <button
              type="button"
              className="post-like-count"
              aria-label={likesCountLabel}
              data-tooltip={likesCountLabel}
              onClick={() => setLikesOpen(true)}
            >
              {countText}
            </button>
          )}
        </span>
        {likesOpen && (
          <LikesDialog open={likesOpen} onClose={() => setLikesOpen(false)} subject={subject} />
        )}
      </>
    );
  }

  return (
    <>
      <span className="header-like-group">
        <Button
          variant="secondary"
          size="sm"
          pressed={liked}
          disabled={pending || hydrating}
          onClick={toggle}
          aria-label={label}
          tooltip={label}
          className="header-like-toggle"
        >
          <Heart
            size={16}
            aria-hidden
            className={liked ? "like-heart like-heart--on" : "like-heart"}
          />
        </Button>
        {countText && (
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setLikesOpen(true)}
            aria-label={likesCountLabel}
            className="header-like-count"
          >
            {countText}
          </Button>
        )}
      </span>
      {likesOpen && (
        <LikesDialog open={likesOpen} onClose={() => setLikesOpen(false)} subject={subject} />
      )}
    </>
  );
}

type LikeScopeValue = {
  /** Resolves per-subject batch state so paginated batches don't appear hydrated early. */
  stateOf: (subject: string) => {
    actor: string | null | undefined;
    entry: LikeEntry | undefined;
    loadFailed: boolean;
  };
  retry: () => void;
  sync: (subject: string, next: LikeEntry) => void;
};

const LikeScopeContext = createContext<LikeScopeValue | null>(null);

/**
 * Batches like counts and viewer state for every `subjects` AT-URI rendered
 * inside a timeline or feed through TanStack Query (`likesBatchQuery`). Each
 * new page of subjects appends immutable batches so prior pages stay cached;
 * switching "Act as" resets `queryKeys.likesAll` so likes always write as the
 * active account.
 */
export function LikeScope({ subjects, children }: { subjects: string[]; children: ReactNode }) {
  const queryClient = useQueryClient();
  const [batches, setBatches] = useState<string[][]>(() => chunkNewSubjects(subjects, new Set()));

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
    queries: activeBatches.map((batch) => likesBatchQuery(batch)),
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
      if (!res) return { actor: undefined, entry: undefined, loadFailed: false };
      if (res.data !== undefined) {
        return { actor: res.data.actor, entry: res.data.likes[subject], loadFailed: false };
      }
      return { actor: undefined, entry: undefined, loadFailed: res.isError };
    },
    [subjectBatch, results],
  );

  const sync = useCallback(
    (subject: string, next: LikeEntry) => {
      queryClient.setQueriesData<LikesBatchResponse>(
        { queryKey: queryKeys.likesBatchAll },
        (previous) => {
          if (!previous?.likes || !(subject in previous.likes)) return previous;
          return {
            ...previous,
            likes: { ...previous.likes, [subject]: next },
          };
        },
      );
    },
    [queryClient],
  );

  const retry = useCallback(() => {
    void queryClient.refetchQueries({ queryKey: queryKeys.likesBatchAll });
  }, [queryClient]);

  const value = useMemo(() => ({ stateOf, retry, sync }), [stateOf, retry, sync]);

  return <LikeScopeContext value={value}>{children}</LikeScopeContext>;
}

/** Compact Like button inside a `<LikeScope>` timeline/feed post. */
export function PostLikeButton({ subject }: { subject: string }) {
  const ctx = useContext(LikeScopeContext);
  const state = ctx?.stateOf(subject);
  return (
    <LikeButton
      subject={subject}
      actor={ctx ? state?.actor : null}
      initialCount={state?.entry?.count ?? 0}
      initialLikeUri={state?.entry?.likeUri ?? null}
      variant="post"
      onSync={ctx?.sync}
      loadFailed={state?.loadFailed ?? false}
      onRetryLoad={ctx?.retry}
    />
  );
}
