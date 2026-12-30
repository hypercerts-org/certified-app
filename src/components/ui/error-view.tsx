"use client";

// The card shown when a page fails to load.

import { Button, Eyebrow, Heading, Text } from "@hypercerts-org/ui-react";
import { ArrowLeft, Explore, RotateCw } from "@hypercerts-org/ui-react/icons";
import { useRouter } from "next/navigation";
import GuillocheArt from "@/components/landing/guilloche-art";

function getErrorDigest(error: unknown): string | null {
  if (typeof error === "object" && error !== null && "digest" in error) {
    const { digest } = error as { digest?: unknown };
    if (typeof digest === "string" && digest.trim()) return digest.trim();
  }
  return null;
}

/** Friendly recovery card shown when a route hits a temporary server or network error. */
export function ErrorView({
  error,
  retry,
  homeHref = "/explore",
}: {
  error: unknown;
  retry: () => void;
  homeHref?: string;
}) {
  const router = useRouter();
  const digest = getErrorDigest(error);

  return (
    <div className="error-view">
      <div className="error-view-card">
        <div className="error-view-art" aria-hidden>
          <GuillocheArt flat idPrefix="error-view" />
        </div>
        <div className="error-view-body">
          <Eyebrow as="p" className="error-view-eyebrow">
            Temporary hiccup
          </Eyebrow>
          <Heading level={1} size="display-3" className="error-view-title">
            We couldn&apos;t load this page right now
          </Heading>
          <Text tone="muted" className="error-view-copy">
            Nothing was lost. This is usually a brief connection issue with the network or data
            index. Try reloading, or head back to where you were.
          </Text>
          <div className="error-view-actions">
            <Button variant="primary" size="sm" onClick={() => retry()}>
              <RotateCw size={15} aria-hidden />
              Try again
            </Button>
            <Button variant="secondary" size="sm" onClick={() => router.back()}>
              <ArrowLeft size={15} aria-hidden />
              Go back
            </Button>
            <Button href={homeHref} variant="ghost" size="sm">
              <Explore size={15} aria-hidden />
              Explore
            </Button>
          </div>
          {digest && <p className="error-view-ref">Reference: {digest}</p>}
        </div>
      </div>
    </div>
  );
}
