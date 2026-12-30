"use client";

// Puts a page's main action in the phone's top bar.

import { Button } from "@hypercerts-org/ui-react";
import { Plus } from "@hypercerts-org/ui-react/icons";
import { type ReactNode, useEffect, useLayoutEffect, useState } from "react";
import { createPortal } from "react-dom";
import { SECTION_ACTION } from "@/components/ui/button-roles";

const useIsomorphicLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

/**
 * Portals a page's primary action trigger into the right slot of the phone top
 * bar (`< 48rem`). Uses a layout effect so attaching and detaching happen
 * before paint across mount and Next.js 16 `<Activity>` route transitions.
 * Keep stateful dialogs outside this portal so viewport resizes across `48rem`
 * never unmount an open dialog.
 */
export function PhoneHeaderAction({ children }: { children: ReactNode }) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);

  useIsomorphicLayoutEffect(() => {
    const media = window.matchMedia("(width < 48rem)");
    const sync = () => {
      setSlot(media.matches ? document.getElementById("phone-header-action") : null);
    };
    sync();
    media.addEventListener("change", sync);
    return () => {
      media.removeEventListener("change", sync);
      setSlot(null);
    };
  }, []);

  return slot ? createPortal(children, slot) : null;
}

/**
 * Primary `+` section action trigger paired across viewports: renders full
 * `label` inline on tablet/desktop and portals compact `phoneLabel` (with full
 * `aria-label`) into the phone top bar while keeping any sibling dialog
 * mounted outside `PhoneHeaderAction`.
 */
export function ResponsiveSectionAction({
  label,
  phoneLabel,
  onClick,
}: {
  label: string;
  phoneLabel: string;
  onClick: () => void;
}) {
  return (
    <>
      <Button {...SECTION_ACTION} className="desktop-only" onClick={onClick}>
        <Plus size={16} aria-hidden />
        {label}
      </Button>
      <PhoneHeaderAction>
        <Button {...SECTION_ACTION} aria-label={label} onClick={onClick}>
          <Plus size={16} aria-hidden />
          {phoneLabel}
        </Button>
      </PhoneHeaderAction>
    </>
  );
}
