// The 404 page for addresses outside the site's navigation.

import { Button } from "@hypercerts-org/ui-react";
import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/page-title";

export const metadata: Metadata = { title: "Not found" };

/** Fallback 404 for unmatched URLs outside `(site)` (e.g. `/welcome/missing`). */
export default function RootNotFound() {
  return (
    <main className="mx-auto w-full max-w-hc-page px-4 py-12 md:px-6">
      <div className="page">
        <PageHeader
          title="Not found"
          description="There's no account or page at this address. Check the username, or look for it in Explore."
        />
        <div>
          <Button href="/explore" variant="secondary">
            Explore
          </Button>
        </div>
      </div>
    </main>
  );
}
