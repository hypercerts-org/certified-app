"use client";

// Invisible background reconciler rendered only while a workspace page is
// displaying one or more pending Valkey overlay entries. Gently re-checks the
// index on an exponential backoff until the server render reports `active=false`.

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { revalidatePendingBucket } from "@/lib/hypercerts/pending-sync-action";
import type { PendingBucket } from "@/lib/hypercerts/pending-writes";

const POLL_DELAYS_MS = [3_000, 5_000, 8_000, 12_000, 20_000];

export function PendingSync({
  active,
  repo,
  bucket,
  listUri,
}: {
  active: boolean;
  repo: string;
  bucket: PendingBucket;
  listUri?: string;
}) {
  const router = useRouter();

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let attempt = 0;

    const tick = () => {
      if (cancelled || attempt >= POLL_DELAYS_MS.length) return;
      const delay = POLL_DELAYS_MS[attempt++];
      timer = setTimeout(async () => {
        if (cancelled) return;
        try {
          const result = await revalidatePendingBucket(repo, bucket, listUri);
          if (cancelled || !result.ok) return;
        } catch {
          return;
        }
        router.refresh();
        tick();
      }, delay);
    };

    tick();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [active, repo, bucket, listUri, router]);

  return null;
}
