"use client";

import { type ReactNode, useEffect, useState } from "react";
import { createPortal } from "react-dom";

/**
 * Portals a page's primary action button into the right slot of the phone top
 * bar (`< 48rem`). Renders nothing on tablet/desktop so interactive buttons
 * and dialogs aren't duplicated outside phone viewports.
 */
export function PhoneHeaderAction({ children }: { children: ReactNode }) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);

  useEffect(() => {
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
