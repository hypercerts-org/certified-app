"use client";

// The landing page top bar's frame, which turns into a floating bar on scroll.

import { type ReactNode, useEffect, useState } from "react";

/**
 * Floating sticky topbar frame matching hypercerts.org v2: transparent over
 * the stone canvas at rest, morphing into a frosted rounded pill bar on scroll.
 */
export default function LandingTopBarShell({ children }: { children: ReactNode }) {
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <header className="lp-topbar">
      <div className="lp-topbar__bar" data-scrolled={scrolled || undefined}>
        {children}
      </div>
    </header>
  );
}
