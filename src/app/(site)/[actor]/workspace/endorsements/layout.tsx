import { EndorseSomeone } from "@/components/workspace-endorsements";
import { WorkspaceTabbedLayout, type WorkspaceTabSpec } from "@/components/workspace-section-head";
import { getEndorsements, listLists } from "@/lib/hypercerts/queries";

// Workspace → Endorsements: received, given and the endorsement lists, each
// its own page under the tab bar. Every count and row is public data about
// the account, cached, so the tabs' links prefetch their pages.

const numberFormat = new Intl.NumberFormat("en");

const TABS: readonly WorkspaceTabSpec[] = [
  { label: "Received", path: "" },
  { label: "Given", path: "/given" },
  { label: "Endorsement lists", path: "/lists" },
];

async function loadCounts(did: string) {
  const [{ receivedCount, hiddenCount, given }, { lists }] = await Promise.all([
    getEndorsements(did),
    listLists(did),
  ]);
  const shown = numberFormat.format(receivedCount);
  return [
    // The API's totals, the numbers the profile and the Overview give,
    // with the hidden ones beside them.
    hiddenCount > 0 ? `${shown} · ${numberFormat.format(hiddenCount)} hidden` : shown,
    numberFormat.format(given),
    numberFormat.format(lists.filter((list) => list.kind === "Endorsements").length),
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
      renderAction={(did) => <EndorseSomeone repo={did} />}
    >
      {children}
    </WorkspaceTabbedLayout>
  );
}
