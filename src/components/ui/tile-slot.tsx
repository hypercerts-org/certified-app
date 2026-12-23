"use client";

// Where a page places a tile: its loading state, and its own error state if it
// fails.

import { Banner, Button } from "@hypercerts-org/ui-react";
import { catchError, type ErrorInfo } from "next/error";
import { type ReactNode, Suspense } from "react";
import { Tile } from "./tile";

function TileError({ title }: { title: string }, { retry }: ErrorInfo) {
  return (
    <Tile title={title}>
      {/* A section's failure is a Banner: ErrorMessage is a field's, and
          its alert would interrupt a screen reader as the tile streams in. */}
      <Banner
        tone="danger"
        action={
          <Button variant="secondary" size="sm" onClick={() => retry()}>
            Try again
          </Button>
        }
      >
        This couldn't be loaded right now.
      </Banner>
    </Tile>
  );
}

const TileBoundary = catchError(TileError);

/** Where a page places a tile: a skeleton while it loads, and its own error
 *  state if it fails, so neither holds up the rest of the page. */
export function TileSlot({
  title,
  skeleton,
  children,
}: {
  title: string;
  /** The tile's content while it loads, or null to render nothing until ready. */
  skeleton: ReactNode;
  children: ReactNode;
}) {
  return (
    <TileBoundary title={title}>
      <Suspense fallback={skeleton === null ? null : <Tile title={title}>{skeleton}</Tile>}>
        {children}
      </Suspense>
    </TileBoundary>
  );
}
