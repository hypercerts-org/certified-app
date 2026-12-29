// The frame of Workspace → Badges: Create badge, and the Received and Awarded
// tabs.

import { NewBadge } from "@/components/workspace/workspace-badges";
import {
  WorkspaceTabbedLayout,
  type WorkspaceTabSpec,
} from "@/components/workspace/workspace-section-head";
import type { Did } from "@/lib/records/identifiers";
import { getAccountStats } from "@/server/hypercerts/queries";

// Workspace → Badges: those others awarded the account (Received), and the
// badges it created or awarded to others (Awarded). Each tab is its own page
// under the tab bar; counts and rows are cached public data.

const TABS: readonly WorkspaceTabSpec[] = [
  { label: "Received", path: "" },
  { label: "Awarded", path: "/awarded" },
];

async function loadCounts(did: Did) {
  const [{ badgesAccepted, badgesUnanswered, badgesRejected, badgesAwarded }] =
    await getAccountStats(did);
  return [badgesAccepted + badgesUnanswered + badgesRejected, badgesAwarded].map((n) =>
    n > 0 ? String(n) : undefined,
  );
}

export default function BadgesLayout({
  children,
  params,
}: LayoutProps<"/[actor]/workspace/badges">) {
  return (
    <WorkspaceTabbedLayout
      title="Badges"
      section="/badges"
      tabs={TABS}
      params={params}
      loadCounts={loadCounts}
      renderAction={(did) => <NewBadge repo={did} />}
      renderPhoneAction={(did) => <NewBadge repo={did} compact />}
    >
      {children}
    </WorkspaceTabbedLayout>
  );
}
