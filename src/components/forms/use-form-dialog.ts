"use client";

// Opening and closing a dialog whose form loads when it is needed.

import { useState } from "react";

/**
 * Whether a dialog with a form is open. Its code loads when it first opens (`next/dynamic`), so
 * render it once `opened`; it then stays, with what was filled in.
 */
export function useFormDialog() {
  const [opened, setOpened] = useState(false);
  const [open, setOpen] = useState(false);
  return {
    opened,
    show: () => {
      setOpened(true);
      setOpen(true);
    },
    dialog: { open, onClose: () => setOpen(false) },
  };
}
