// Hook that reads likes or comment counts for a feed's records in batches.

import { type UseQueryOptions, type UseQueryResult, useQueries } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { HttpError, splitNewSubjects } from "@/lib/query-keys";
import type { AtUri } from "@/lib/records/identifiers";

// upstream: feed-counts
/**
 * Reads every `subjects` AT-URI a timeline or feed renders in batches through
 * `queryFor`, and returns each subject's batch result. Each new page of
 * subjects appends immutable batches so prior pages stay cached.
 */
export function useSubjectBatches<T, K extends readonly unknown[]>(
  subjects: AtUri[],
  queryFor: (batch: AtUri[]) => UseQueryOptions<T, Error, T, K>,
): (subject: AtUri) => Pick<UseQueryResult<T>, "data" | "isError"> | undefined {
  const [batches, setBatches] = useState<AtUri[][]>(() => splitNewSubjects(subjects, new Set()));

  const seen = useMemo(() => new Set(batches.flat()), [batches]);
  const extra = useMemo(() => splitNewSubjects(subjects, seen), [subjects, seen]);
  const activeBatches = useMemo(
    () => (extra.length > 0 ? [...batches, ...extra] : batches),
    [batches, extra],
  );
  useEffect(() => {
    if (extra.length === 0) return;
    setBatches((prev) => {
      const added = splitNewSubjects(subjects, new Set(prev.flat()));
      return added.length > 0 ? [...prev, ...added] : prev;
    });
  }, [subjects, extra.length]);

  const results = useQueries({ queries: activeBatches.map((batch) => queryFor(batch)) });
  const viewerError = results.find(
    ({ error }) => error instanceof HttpError && error.status === 409,
  )?.error;
  useEffect(() => {
    if (!viewerError) return;
    toast.error(viewerError.message, {
      id: "engagement-viewer-changed",
      action: { label: "Reload", onClick: () => window.location.reload() },
    });
  }, [viewerError]);

  const subjectBatch = useMemo(() => {
    const map = new Map<string, number>();
    activeBatches.forEach((batch, i) => {
      for (const subject of batch) map.set(subject, i);
    });
    return map;
  }, [activeBatches]);

  return useCallback(
    (subject: AtUri) => {
      // A failed refetch retains old data. Don't offer writes as a stale actor.
      if (viewerError) return { data: undefined, isError: true };
      const index = subjectBatch.get(subject);
      return index === undefined ? undefined : results[index];
    },
    [subjectBatch, results, viewerError],
  );
}
