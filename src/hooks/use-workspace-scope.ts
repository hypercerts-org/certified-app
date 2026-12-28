"use client";

// The All / My organizations / Personal choice on a personal workspace's
// Overview and Projects. It lives in the address (?scope=groups|personal; All
// is left out), so it is there on the first render, survives a reload, and
// links carry it: the Overview's figures open Projects in the same scope.

import { useSearchParams } from "next/navigation";
import { useCallback } from "react";
import type { WorkspaceTrailScope } from "@/server/hypercerts/queries";

function scopeFrom(value: string | null): WorkspaceTrailScope {
  return value === "groups" || value === "personal" ? value : "all";
}

/** The page's scope, and a setter that changes the address without a reload. */
export function useWorkspaceScope(): readonly [
  WorkspaceTrailScope,
  (next: WorkspaceTrailScope) => void,
] {
  const params = useSearchParams();
  const scope = scopeFrom(params.get("scope"));
  const setScope = useCallback((next: WorkspaceTrailScope) => {
    const url = new URL(window.location.href);
    if (next === "all") url.searchParams.delete("scope");
    else url.searchParams.set("scope", next);
    // Next keeps useSearchParams in step with the History API, without a server round trip.
    window.history.replaceState(null, "", url);
  }, []);
  return [scope, setScope] as const;
}
