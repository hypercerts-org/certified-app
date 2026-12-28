"use client";

// Shown inside the site's navigation when a page fails.

import { ErrorView } from "@/components/ui/error-view";

export default function SiteError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <div className="page">
      <ErrorView error={error} retry={retry} />
    </div>
  );
}
