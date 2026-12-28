"use client";

// Hook that gives a Blob a temporary URL, for previewing a picked image.

import { useEffect, useState } from "react";

/**
 * Creates an object URL for `blob` inside an effect and revokes it on cleanup.
 * Safe under React Strict Mode (unlike creating in `useMemo` and revoking in `useEffect`).
 */
export function useObjectUrl(blob: Blob | null): string | null {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!blob) {
      setUrl(null);
      return;
    }
    const next = URL.createObjectURL(blob);
    setUrl(next);
    return () => {
      URL.revokeObjectURL(next);
    };
  }, [blob]);

  return url;
}
