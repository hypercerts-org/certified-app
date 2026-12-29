"use client";

// Hook that switches the acting-as identity and drops what was cached for the
// previous one.

import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { switchActingAs } from "@/actions/acting-as";
import { queryKeys } from "@/lib/query-keys";
import type { Did } from "@/lib/records/identifiers";

/**
 * Act as another identity (you, or an organization you belong to): the
 * Server Action sets it and re-renders the page; likes and comments cached
 * for the previous identity are dropped. Resolves to the previous acting-as
 * DID on success (for Undo), or null on failure after reporting the error.
 */
export function useActAs() {
  const queryClient = useQueryClient();
  return async (did: Did, name: string): Promise<Did | null> => {
    const result = await switchActingAs(did).catch(() => null);
    if (!result?.ok) {
      toast.error(`Couldn't switch to ${name}. Try again.`);
      return null;
    }
    void queryClient.resetQueries({ queryKey: queryKeys.reactionsAll });
    void queryClient.resetQueries({ queryKey: queryKeys.commentsAll });
    return result.previous;
  };
}
