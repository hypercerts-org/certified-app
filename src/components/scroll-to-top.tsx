"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { safeDecodePathname } from "@/lib/validate";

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
let previousHref: string | null = null;
let currentHref: string | null = null;
let currentPath: string | null = null;

/**
 * Marks the next pathname change (e.g. `ProfileAddress` replaceState or an
 * in-page tab switch) as in-place so scroll stays put. When `pathname` is
 * given, only a navigation landing on that path is suppressed.
 */
export function suppressNextScrollToTop(pathname?: string) {
  skipNextScroll = pathname ? safeDecodePathname(pathname).toLowerCase() : true;
}

/**
 * The last in-app URL visited before `forPathname`, regardless of whether
 * `ScrollToTop`'s effect has committed the new route yet.
 */
export function getPreviousHref(forPathname: string): string | null {
  const normalized = safeDecodePathname(forPathname).toLowerCase();
  if (currentPath && currentPath !== normalized) return currentHref;
  return previousHref;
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
    const nextHref = `${window.location.pathname}${window.location.search}`;

    if (first.current) {
      first.current = false;
      currentPath = normalized;
      currentHref = nextHref;
      return;
    }

    const expected = skipNextScroll;
    if (expected !== null) skipNextScroll = null;

    // Canonical URL replace (`ProfileAddress`, `expected === true`) updates
    // the current address in place without overwriting where the user came from.
    if (expected !== true && currentPath && currentPath !== normalized) {
      previousHref = currentHref;
    }
    currentPath = normalized;
    currentHref = nextHref;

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
