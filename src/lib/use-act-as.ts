"use client";

import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { switchActingAs } from "@/lib/acting-as-actions";
import { queryKeys } from "@/lib/query-keys";

/**
 * Act as another identity (you, or an organization you belong to): the
 * Server Action sets it and re-renders the page; likes and comments cached
 * for the previous identity are dropped. On failure (a refusal or a dropped
 * connection) it says so and resolves false, so the caller stays put.
 */
export function useActAs() {
  const queryClient = useQueryClient();
  return async (did: string, name: string): Promise<boolean> => {
    const result = await switchActingAs(did).catch(() => null);
    if (!result?.ok) {
      toast.error(`Couldn't switch to ${name}. Try again.`);
      return false;
    }
    void queryClient.resetQueries({ queryKey: queryKeys.reactionsAll });
    void queryClient.resetQueries({ queryKey: queryKeys.commentsAll });
    return true;
  };
}
