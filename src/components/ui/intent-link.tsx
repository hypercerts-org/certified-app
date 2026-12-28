"use client";

// A link that prefetches its page's content only on hover, focus or touch.

import Link from "next/link";
import { type ComponentProps, useState } from "react";
import { LinkPending } from "@/components/ui/link-pending";

/**
 * A link in a list or grid, or to one of a page's tabs. Every visible link prefetches the destination's
 * shared App Shell; its own cached content only once the pointer is on it,
 * it has focus, or a finger touches it ("Hover-triggered prefetch" in the
 * Next.js prefetching guide). `<Link prefetch>` on every row would make one
 * server request per visible row, and on a page's tabs and figures would load
 * every tab's lists with the page. The sidebar uses `<Link prefetch>`
 * directly: a few links, to pages everyone opens.
 *
 * It marks itself while its page loads (LinkPending): dimmed, or as the
 * current page with `pendingLook="current"` (tabs).
 */
export function IntentLink({
  onMouseEnter,
  onFocus,
  onTouchStart,
  children,
  pendingLook = "dim",
  ...props
}: ComponentProps<typeof Link> & { pendingLook?: "current" | "dim" }) {
  const [intent, setIntent] = useState(false);
  return (
    <Link
      {...props}
      prefetch={intent ? true : "auto"}
      onMouseEnter={(event) => {
        setIntent(true);
        onMouseEnter?.(event);
      }}
      onFocus={(event) => {
        setIntent(true);
        onFocus?.(event);
      }}
      onTouchStart={(event) => {
        setIntent(true);
        onTouchStart?.(event);
      }}
    >
      {children}
      <LinkPending look={pendingLook} />
    </Link>
  );
}
