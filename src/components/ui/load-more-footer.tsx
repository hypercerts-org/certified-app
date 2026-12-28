"use client";

// The Load more button and error message under a list.

import { Button, ErrorMessage } from "@hypercerts-org/ui-react";

/** Shared error banner and "Load more" button for `useCursorPages` lists. */
export function LoadMoreFooter({
  error,
  hasMore,
  loading,
  onLoadMore,
}: {
  error: string | null;
  hasMore: boolean;
  loading: boolean;
  onLoadMore: () => void;
}) {
  return (
    <>
      {error && <ErrorMessage live>{error}</ErrorMessage>}
      {hasMore && (
        <Button variant="secondary" loading={loading} onClick={onLoadMore}>
          Load more
        </Button>
      )}
    </>
  );
}
