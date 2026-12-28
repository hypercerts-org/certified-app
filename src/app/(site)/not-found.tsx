// The 404 page inside the site's navigation, for an unknown account, project or
// page.

import { Button } from "@hypercerts-org/ui-react";
import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/page-title";

export const metadata: Metadata = { title: "Not found" };

export default function NotFound() {
  return (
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
  );
}
