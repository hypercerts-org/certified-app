"use client";

// Shown when the landing page fails.

import { ErrorView } from "@/components/ui/error-view";

export default function WelcomeError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <main className="mx-auto w-full max-w-hc-page px-4 py-12 md:px-6">
      <ErrorView error={error} retry={retry} homeHref="/" />
    </main>
  );
}
