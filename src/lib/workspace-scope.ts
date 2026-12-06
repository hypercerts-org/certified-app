"use client";

// Shared All / My groups / Only mine selection for a personal workspace, kept
// in sync between Overview and Projects across sidebar and stat-card navigation.

import { useCallback, useSyncExternalStore } from "react";
import type { WorkspaceTrailScope } from "@/lib/hypercerts/queries";

const STORAGE_PREFIX = "certified:workspace-scope:";
const memory = new Map<string, WorkspaceTrailScope>();
const listeners = new Set<() => void>();

function isScope(value: unknown): value is WorkspaceTrailScope {
  return value === "all" || value === "groups" || value === "personal";
}

function readScope(did: string): WorkspaceTrailScope {
  const cached = memory.get(did);
  if (cached) return cached;
  try {
    const stored = window.sessionStorage.getItem(`${STORAGE_PREFIX}${did}`);
    if (isScope(stored)) {
      memory.set(did, stored);
      return stored;
    }
  } catch {
    // Private browsing or blocked storage: fall back to in-memory default.
  }
  return "all";
}

function writeScope(did: string, scope: WorkspaceTrailScope) {
  memory.set(did, scope);
  try {
    window.sessionStorage.setItem(`${STORAGE_PREFIX}${did}`, scope);
  } catch {
    // Ignore storage quota / privacy errors; in-memory state still syncs the tab.
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const serverSnapshot = (): WorkspaceTrailScope => "all";

/** Persisted personal-workspace scope ("all" | "groups" | "personal") for `did`. */
export function useWorkspaceScope(
  did: string,
): readonly [WorkspaceTrailScope, (next: WorkspaceTrailScope) => void] {
  const scope = useSyncExternalStore(subscribe, () => readScope(did), serverSnapshot);
  const setScope = useCallback((next: WorkspaceTrailScope) => writeScope(did, next), [did]);
  return [scope, setScope] as const;
}
