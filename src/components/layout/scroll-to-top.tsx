"use client";

// Scrolls to the top when a link opens another page.

import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { safeDecodePathname } from "@/lib/records/validate";

/**
 * Every link to another page opens it at the top. Next.js scrolls only when
 * the part of the page that changed starts out of view, and then only to that
 * part: a page under the site header, or one whose content starts within the
 * viewport, kept the old position and hid its header. Back and forward are
 * left to the browser, which restores where the reader was; a link that
 * changes only the query (Explore's filters, `scroll={false}`), switches an
 * in-page tab, or changes the hash doesn't move the page.
 */
let skipNextScroll: true | string | null = null;

/**
 * Marks the next pathname change (e.g. `ProfileAddress` replaceState or an
 * in-page tab switch) as in-place so scroll stays put. When `pathname` is
 * given, only a navigation landing on that path is suppressed.
 */
export function suppressNextScrollToTop(pathname?: string) {
  skipNextScroll = pathname ? safeDecodePathname(pathname).toLowerCase() : true;
}

export function ScrollToTop() {
  const pathname = usePathname();
  const first = useRef(true);
  const fromHistory = useRef(false);

  useEffect(() => {
    const onPopState = () => {
      fromHistory.current = true;
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  useEffect(() => {
    const normalized = safeDecodePathname(pathname).toLowerCase();

    if (first.current) {
      first.current = false;
      return;
    }

    const expected = skipNextScroll;
    if (expected !== null) skipNextScroll = null;

    if (expected === true || expected === normalized) {
      return;
    }
    if (fromHistory.current) {
      fromHistory.current = false;
      return;
    }
    if (window.location.hash) return;
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
  }, [pathname]);

  return null;
}
