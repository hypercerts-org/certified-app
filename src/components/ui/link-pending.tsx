"use client";

// Marks a clicked link while its page loads.

import { useLinkStatus } from "next/link";

/**
 * Inside a <Link>: marks it while its page loads, so the click shows at once
 * even when the page wasn't prefetched (in development, nothing is; in
 * production, a link clicked before its prefetch finished). globals.css
 * ("Instant feedback") gives a navigation link (tabs, the sidebar) the
 * current page's look, `look="current"`, and dims any other, `look="dim"`.
 * IntentLink adds one to every list, card and figure link.
 */
export function LinkPending({ look = "current" }: { look?: "current" | "dim" }) {
  const { pending } = useLinkStatus();
  return (
    <span
      className="link-pending"
      data-look={look}
      data-pending={pending || undefined}
      aria-hidden
    />
  );
}
