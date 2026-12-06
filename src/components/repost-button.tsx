"use client";

// Repost button + batched timeline scope (`RepostScope`) backed by
// `@hypercerts-org/sdk/social` (`repost` / `unrepost`),
// `/api/reposts`, and TanStack Query (`repostsBatchQuery`).

import { Button } from "@hypercerts-org/ui-react";
import { useQueries, useQueryClient } from "@tanstack/react-query";
import { Repeat2 } from "lucide-react";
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
import { RepostsDialog } from "@/components/likes-dialog";
import { formatCount } from "@/lib/format";
import * as repostActions from "@/lib/hypercerts/repost-actions";
import {
  chunkNewSubjects,
  queryKeys,
  type RepostEntry,
  type RepostsBatchResponse,
  repostsBatchQuery,
} from "@/lib/query-keys";
import { signInHref } from "@/lib/validate";

export type { RepostEntry };

const lost = (action: "repost" | "unrepost") =>
  ({
    ok: false,
    message:
      action === "repost"
        ? "We couldn't confirm the repost. Reload to check."
        : "We couldn't confirm removing the repost. Reload to check.",
  }) as const;

/**
 * Interactive Repost button for any AT Protocol record (`subject` AT-URI).
 *
 * - `variant="header"`: secondary `sm` button in record page headers.
 * - `variant="post"`: compact quiet button in timeline/feed post footers.
 */
export function RepostButton({
  subject,
  path,
  actor,
  initialCount,
  initialRepostUri,
  variant = "post",
  onSync,
  loadFailed = false,
  onRetryLoad,
}: {
  subject: string;
  /** Return path if a signed-out visitor clicks Repost. */
  path?: string;
  /** Acting account DID, `null` when signed out, or `undefined` while still hydrating. */
  actor: string | null | undefined;
  initialCount: number;
  initialRepostUri: string | null;
  variant?: "header" | "post";
  /** Optional callback to keep a parent `RepostScope` cache in sync after toggle. */
  onSync?: (subject: string, next: RepostEntry) => void;
  /** True when batch hydration failed, so clicking retries instead of staying stuck disabled. */
  loadFailed?: boolean;
  onRetryLoad?: () => void;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const queryClient = useQueryClient();
  const returnPath = path ?? pathname ?? "/";
  const [repostsOpen, setRepostsOpen] = useState(false);

  const [override, setOverride] = useState<{
    baseCount: number;
    baseRepostUri: string | null;
    entry: RepostEntry;
  } | null>(null);
  const committed: RepostEntry =
    override && override.baseCount === initialCount && override.baseRepostUri === initialRepostUri
      ? override.entry
      : { count: initialCount, repostUri: initialRepostUri };

  const [optimistic, setOptimistic] = useOptimistic(committed);
  const [pending, startTransition] = useTransition();

  const reposted = optimistic.repostUri !== null;
  const hydrating = actor === undefined && !loadFailed;

  const toggle = () => {
    if (hydrating || pending) return;
    if (actor === undefined && loadFailed) {
      toast.error("Couldn't load reposts right now. Retrying…");
      onRetryLoad?.();
      return;
    }
    if (actor === null || actor === undefined) {
      router.push(signInHref(returnPath));
      return;
    }

    const before = committed;
    const baseCount = initialCount;
    const baseRepostUri = initialRepostUri;
    const nextReposted = before.repostUri === null;
    const nextOptimistic: RepostEntry = {
      count: Math.max(0, before.count + (nextReposted ? 1 : -1)),
      repostUri: nextReposted ? "pending" : null,
    };

    startTransition(async () => {
      setOptimistic(nextOptimistic);
      const result = nextReposted
        ? await repostActions.repostRecord({ repo: actor, subject }).catch(() => lost("repost"))
        : await repostActions
            .unrepostRecord({
              repo: actor,
              subject,
              uris: before.repostUri && before.repostUri !== "pending" ? [before.repostUri] : [],
            })
            .catch(() => lost("unrepost"));

      if (!result.ok) {
        toast.error(result.message);
        return;
      }

      const settled: RepostEntry = {
        count: nextOptimistic.count,
        repostUri: result.repostUri,
      };
      setOverride({ baseCount, baseRepostUri, entry: settled });
      if (onSync) {
        onSync(subject, settled);
      } else {
        queryClient.setQueriesData<RepostsBatchResponse>(
          { queryKey: queryKeys.repostsBatchAll },
          (previous) => {
            if (!previous?.reposts || !(subject in previous.reposts)) return previous;
            return {
              ...previous,
              reposts: { ...previous.reposts, [subject]: settled },
            };
          },
        );
      }
      void queryClient.invalidateQueries({ queryKey: queryKeys.repostsList(subject) });
    });
  };

  const countText = optimistic.count > 0 ? formatCount(optimistic.count) : null;
  const label = reposted ? "Undo repost" : "Repost";
  const repostsCountLabel =
    optimistic.count === 1 ? "View 1 repost" : `View ${formatCount(optimistic.count)} reposts`;

  if (variant === "post") {
    return (
      <>
        <span className="post-like-group">
          <button
            type="button"
            className="post-like-button"
            aria-pressed={reposted}
            aria-label={label}
            data-tooltip={label}
            disabled={pending || hydrating}
            onClick={toggle}
          >
            <Repeat2
              size={15}
              strokeWidth={1.75}
              aria-hidden
              className={reposted ? "repost-icon repost-icon--on" : "repost-icon"}
            />
          </button>
          {countText && (
            <button
              type="button"
              className="post-like-count"
              aria-label={repostsCountLabel}
              data-tooltip={repostsCountLabel}
              onClick={() => setRepostsOpen(true)}
            >
              {countText}
            </button>
          )}
        </span>
        {repostsOpen && (
          <RepostsDialog
            open={repostsOpen}
            onClose={() => setRepostsOpen(false)}
            subject={subject}
          />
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
          pressed={reposted}
          disabled={pending || hydrating}
          onClick={toggle}
          aria-label={label}
          tooltip={label}
          className="header-like-toggle"
        >
          <Repeat2
            size={16}
            aria-hidden
            className={reposted ? "repost-icon repost-icon--on" : "repost-icon"}
          />
        </Button>
        {countText && (
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setRepostsOpen(true)}
            aria-label={repostsCountLabel}
            className="header-like-count"
          >
            {countText}
          </Button>
        )}
      </span>
      {repostsOpen && (
        <RepostsDialog open={repostsOpen} onClose={() => setRepostsOpen(false)} subject={subject} />
      )}
    </>
  );
}

type RepostScopeValue = {
  stateOf: (subject: string) => {
    actor: string | null | undefined;
    entry: RepostEntry | undefined;
    loadFailed: boolean;
  };
  retry: () => void;
  sync: (subject: string, next: RepostEntry) => void;
};

const RepostScopeContext = createContext<RepostScopeValue | null>(null);

/**
 * Batches repost counts and viewer state for every `subjects` AT-URI rendered
 * inside a timeline or feed through TanStack Query (`repostsBatchQuery`).
 */
export function RepostScope({ subjects, children }: { subjects: string[]; children: ReactNode }) {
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
    queries: activeBatches.map((batch) => repostsBatchQuery(batch)),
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
        return { actor: res.data.actor, entry: res.data.reposts[subject], loadFailed: false };
      }
      return { actor: undefined, entry: undefined, loadFailed: res.isError };
    },
    [subjectBatch, results],
  );

  const sync = useCallback(
    (subject: string, next: RepostEntry) => {
      queryClient.setQueriesData<RepostsBatchResponse>(
        { queryKey: queryKeys.repostsBatchAll },
        (previous) => {
          if (!previous?.reposts || !(subject in previous.reposts)) return previous;
          return {
            ...previous,
            reposts: { ...previous.reposts, [subject]: next },
          };
        },
      );
    },
    [queryClient],
  );

  const retry = useCallback(() => {
    void queryClient.refetchQueries({ queryKey: queryKeys.repostsBatchAll });
  }, [queryClient]);

  const value = useMemo(() => ({ stateOf, retry, sync }), [stateOf, retry, sync]);

  return <RepostScopeContext value={value}>{children}</RepostScopeContext>;
}

/** Compact Repost button inside a `<RepostScope>` timeline/feed post. */
export function PostRepostButton({ subject }: { subject: string }) {
  const ctx = useContext(RepostScopeContext);
  const state = ctx?.stateOf(subject);
  return (
    <RepostButton
      subject={subject}
      actor={ctx ? state?.actor : null}
      initialCount={state?.entry?.count ?? 0}
      initialRepostUri={state?.entry?.repostUri ?? null}
      variant="post"
      onSync={ctx?.sync}
      loadFailed={state?.loadFailed ?? false}
      onRetryLoad={ctx?.retry}
    />
  );
}
