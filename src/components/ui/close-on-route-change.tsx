"use client";

// Closes a menu or dialog when the page changes.

import { usePathname } from "next/navigation";
import { Suspense, useEffect, useEffectEvent, useRef } from "react";

function RouteChangeWatcher({ onClose }: { onClose: () => void }) {
  const pathname = usePathname();
  const initialPathname = useRef(pathname);
  const close = useEffectEvent(onClose);

  useEffect(() => {
    if (initialPathname.current !== pathname) {
      initialPathname.current = pathname;
      close();
    }
  }, [pathname]);

  return null;
}

/**
 * Closes a layout-level overlay (Popover or Dialog) whenever the route changes
 * — including browser Back/Forward — without unmounting links before
 * `LinkPending` can render. Mount only while `open` is true.
 */
export function CloseOnRouteChange({ open, onClose }: { open: boolean; onClose: () => void }) {
  if (!open) return null;
  return (
    <Suspense fallback={null}>
      <RouteChangeWatcher onClose={onClose} />
    </Suspense>
  );
}
