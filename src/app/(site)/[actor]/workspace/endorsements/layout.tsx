// The frame of Workspace → Endorsements: the action, and the Received, Given
// and Lists tabs.

import { EndorsementsAction } from "@/components/workspace/workspace-endorsements";
import {
  WorkspaceTabbedLayout,
  type WorkspaceTabSpec,
} from "@/components/workspace/workspace-section-head";
import { formatCount } from "@/lib/format";
import type { Did } from "@/lib/records/identifiers";
import { getAccountStats, getLists } from "@/server/hypercerts/queries";

// Workspace → Endorsements: received, given and the endorsement lists, each
// its own page under the tab bar. Every count and row is public data about
// the account, cached, so the tabs' links prefetch their pages.

const TABS: readonly WorkspaceTabSpec[] = [
  { label: "Received", path: "" },
  { label: "Given", path: "/given" },
  { label: "Endorsement lists", path: "/lists" },
];

async function loadCounts(did: Did) {
  const [[account], { lists }] = await Promise.all([getAccountStats(did), getLists(did)]);
  const {
    endorsementsReceived: receivedCount,
    endorsementsHidden: hiddenCount,
    endorsementsGiven: given,
  } = account;
  const totalReceived = receivedCount + hiddenCount;
  const shown = formatCount(receivedCount);
  const endorsementLists = lists.filter((list) => list.kind === "Endorsements").length;
  return [
    totalReceived > 0
      ? hiddenCount > 0
        ? `${shown} · ${formatCount(hiddenCount)} hidden`
        : shown
      : undefined,
    given > 0 ? formatCount(given) : undefined,
    endorsementLists > 0 ? formatCount(endorsementLists) : undefined,
  ];
}

export default function EndorsementsLayout({
  children,
  params,
}: LayoutProps<"/[actor]/workspace/endorsements">) {
  return (
    <WorkspaceTabbedLayout
      title="Endorsements"
      section="/endorsements"
      tabs={TABS}
      params={params}
      loadCounts={loadCounts}
      renderAction={(did) => <EndorsementsAction repo={did} />}
      renderPhoneAction={false}
    >
      {children}
    </WorkspaceTabbedLayout>
  );
}
