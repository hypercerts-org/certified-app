"use client";

// Like and Repost buttons, and the batched timeline scope (`ReactionScope`)
// behind them: one `/api/reactions` request per batch of subjects answers
// both, through TanStack Query (`reactionsBatchQuery`). Writes go through
// `addReaction` / `removeReaction` (@hypercerts-org/sdk/social).

import { Button, Tooltip } from "@hypercerts-org/ui-react";
import { type QueryClient, useQueries, useQueryClient } from "@tanstack/react-query";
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
import { Heart, Repeat } from "@/components/icons";
import { ReactorsDialog } from "@/components/likes-dialog";
import { formatCount } from "@/lib/format";
import { addReaction, removeReaction } from "@/lib/hypercerts/reaction-actions";
import {
  chunkNewSubjects,
  queryKeys,
  type ReactionsBatchResponse,
  reactionsBatchQuery,
} from "@/lib/query-keys";
import type { ReactionEntry, ReactionKind, Reactions } from "@/lib/reactions";
import { signInHref } from "@/lib/validate";

/** How each reaction looks and what it says. */
const UI = {
  like: {
    Icon: Heart,
    iconClass: "like-heart",
    add: "Like",
    remove: "Unlike",
    one: "like",
    many: "likes",
    lost: {
      add: "We couldn't confirm the like. Reload to check.",
      remove: "We couldn't confirm removing the like. Reload to check.",
    },
  },
  repost: {
    Icon: Repeat,
    iconClass: "repost-icon",
    add: "Repost",
    remove: "Undo repost",
    one: "repost",
    many: "reposts",
    lost: {
      add: "We couldn't confirm the repost. Reload to check.",
      remove: "We couldn't confirm removing the repost. Reload to check.",
    },
  },
} as const;

// upstream: feed-counts
/** Writes `entry` into every cached batch that holds `subject`, so other buttons on it agree. */
function syncBatches(
  queryClient: QueryClient,
  subject: string,
  kind: ReactionKind,
  entry: ReactionEntry,
) {
  queryClient.setQueriesData<ReactionsBatchResponse>(
    { queryKey: queryKeys.reactionsBatchAll },
    (previous) => {
      const current = previous?.reactions[subject];
      if (!previous || !current) return previous;
      return {
        ...previous,
        reactions: { ...previous.reactions, [subject]: { ...current, [kind]: entry } },
      };
    },
  );
}

/**
 * Interactive Like or Repost button for any AT Protocol record (`subject` AT-URI).
 *
 * - `variant="header"`: secondary `sm` button in record page headers.
 * - `variant="post"`: compact quiet button in timeline/feed post footers.
 */
export function ReactionButton({
  kind,
  subject,
  path,
  actor,
  initialCount,
  initialUri,
  variant,
  loadFailed = false,
  onRetryLoad,
}: {
  kind: ReactionKind;
  subject: string;
  /** Return path if a signed-out visitor clicks the button. */
  path?: string;
  /** Acting account DID, `null` when signed out, or `undefined` while still hydrating. */
  actor: string | null | undefined;
  initialCount: number;
  /** The acting account's own like or repost URI, or null. */
  initialUri: string | null;
  variant: "header" | "post";
  /** True when batch hydration failed, so clicking retries instead of staying stuck disabled. */
  loadFailed?: boolean;
  onRetryLoad?: () => void;
}) {
  const ui = UI[kind];
  const router = useRouter();
  const pathname = usePathname();
  const queryClient = useQueryClient();
  const returnPath = path ?? pathname ?? "/";
  const [listOpen, setListOpen] = useState(false);

  // Local write override tied to the prop pair it started from, so refreshed
  // server/batch props or actor switches automatically replace stale state.
  const [override, setOverride] = useState<{
    baseCount: number;
    baseUri: string | null;
    entry: ReactionEntry;
  } | null>(null);
  const committed: ReactionEntry =
    override && override.baseCount === initialCount && override.baseUri === initialUri
      ? override.entry
      : { count: initialCount, uri: initialUri };

  const [optimistic, setOptimistic] = useOptimistic(committed);
  const [pending, startTransition] = useTransition();

  const on = optimistic.uri !== null;
  const hydrating = actor === undefined && !loadFailed;

  const toggle = () => {
    if (hydrating || pending) return;
    if (actor === undefined && loadFailed) {
      toast.error(`Couldn't load ${ui.many} right now. Retrying…`);
      onRetryLoad?.();
      return;
    }
    if (actor === null || actor === undefined) {
      router.push(signInHref(returnPath));
      return;
    }

    const before = committed;
    const baseCount = initialCount;
    const baseUri = initialUri;
    const adding = before.uri === null;
    const next: ReactionEntry = {
      count: Math.max(0, before.count + (adding ? 1 : -1)),
      uri: adding ? "pending" : null,
    };
    const step = adding ? "add" : "remove";
    const lost = { ok: false, message: ui.lost[step] } as const;

    startTransition(async () => {
      setOptimistic(next);
      const result = adding
        ? await addReaction({ kind, repo: actor, subject }).catch(() => lost)
        : await removeReaction({
            kind,
            repo: actor,
            subject,
            uris: before.uri && before.uri !== "pending" ? [before.uri] : [],
          }).catch(() => lost);

      if (!result.ok) {
        toast.error(result.message);
        return;
      }

      const settled: ReactionEntry = { count: next.count, uri: result.uri };
      setOverride({ baseCount, baseUri, entry: settled });
      syncBatches(queryClient, subject, kind, settled);
      void queryClient.invalidateQueries({ queryKey: queryKeys.reactionsList(subject, kind) });
    });
  };

  const countText = optimistic.count > 0 ? formatCount(optimistic.count) : null;
  const label = on ? ui.remove : ui.add;
  const countLabel =
    optimistic.count === 1
      ? `View 1 ${ui.one}`
      : `View ${formatCount(optimistic.count)} ${ui.many}`;
  const iconClass = on ? `${ui.iconClass} ${ui.iconClass}--on` : ui.iconClass;
  const dialog = listOpen && (
    <ReactorsDialog
      kind={kind}
      open={listOpen}
      onClose={() => setListOpen(false)}
      subject={subject}
    />
  );

  if (variant === "post") {
    return (
      <>
        <span className="post-like-group">
          <Tooltip content={label}>
            <button
              type="button"
              className="post-like-button"
              aria-pressed={on}
              aria-label={label}
              disabled={pending || hydrating}
              onClick={toggle}
            >
              <ui.Icon size={15} strokeWidth={1.75} aria-hidden className={iconClass} />
            </button>
          </Tooltip>
          {countText && (
            <Tooltip content={countLabel}>
              <button
                type="button"
                className="post-like-count"
                aria-label={countLabel}
                onClick={() => setListOpen(true)}
              >
                {countText}
              </button>
            </Tooltip>
          )}
        </span>
        {dialog}
      </>
    );
  }

  return (
    <>
      <span className="record-utility-group">
        <Button
          variant="secondary"
          size="sm"
          pressed={on}
          disabled={pending || hydrating}
          onClick={toggle}
          aria-label={label}
          tooltip={label}
          className="header-like-toggle"
        >
          <ui.Icon size={16} aria-hidden className={iconClass} />
        </Button>
        {countText && (
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setListOpen(true)}
            aria-label={countLabel}
            tooltip={countLabel}
            className="header-like-count"
          >
            {countText}
          </Button>
        )}
      </span>
      {dialog}
    </>
  );
}

type ReactionScopeValue = {
  /** Resolves per-subject batch state so paginated batches don't appear hydrated early. */
  stateOf: (subject: string) => {
    actor: string | null | undefined;
    reactions: Reactions | undefined;
    loadFailed: boolean;
  };
  retry: () => void;
};

const ReactionScopeContext = createContext<ReactionScopeValue | null>(null);

/**
 * Batches like and repost counts and viewer state for every `subjects` AT-URI
 * rendered inside a timeline or feed through TanStack Query
 * (`reactionsBatchQuery`). Each new page of subjects appends immutable batches
 * so prior pages stay cached; switching "Act as" resets `queryKeys.reactionsAll`
 * so reactions always write as the account shown.
 */
export function ReactionScope({ subjects, children }: { subjects: string[]; children: ReactNode }) {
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
    queries: activeBatches.map((batch) => reactionsBatchQuery(batch)),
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
      if (!res) return { actor: undefined, reactions: undefined, loadFailed: false };
      if (res.data !== undefined) {
        return { actor: res.data.actor, reactions: res.data.reactions[subject], loadFailed: false };
      }
      return { actor: undefined, reactions: undefined, loadFailed: res.isError };
    },
    [subjectBatch, results],
  );

  const retry = useCallback(() => {
    void queryClient.refetchQueries({ queryKey: queryKeys.reactionsBatchAll });
  }, [queryClient]);

  const value = useMemo(() => ({ stateOf, retry }), [stateOf, retry]);

  return <ReactionScopeContext value={value}>{children}</ReactionScopeContext>;
}

/** Compact Repost and Like buttons for a post inside a `<ReactionScope>` timeline or feed. */
export function PostReactions({ subject }: { subject: string }) {
  const ctx = useContext(ReactionScopeContext);
  const state = ctx?.stateOf(subject);
  const button = (kind: ReactionKind) => (
    <ReactionButton
      kind={kind}
      subject={subject}
      actor={ctx ? state?.actor : null}
      initialCount={state?.reactions?.[kind].count ?? 0}
      initialUri={state?.reactions?.[kind].uri ?? null}
      variant="post"
      loadFailed={state?.loadFailed ?? false}
      onRetryLoad={ctx?.retry}
    />
  );
  return (
    <>
      {button("repost")}
      {button("like")}
    </>
  );
}
