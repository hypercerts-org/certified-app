import { EndorsementsAction } from "@/components/workspace-endorsements";
import { WorkspaceTabbedLayout, type WorkspaceTabSpec } from "@/components/workspace-section-head";
import { formatCount } from "@/lib/format";
import {
  hasPendingEntries,
  mergePendingEndorsementCounts,
  mergePendingLists,
} from "@/lib/hypercerts/pending-writes";
import { getEndorsements, listEndorsements, listLists } from "@/lib/hypercerts/queries";

// Workspace → Endorsements: received, given and the endorsement lists, each
// its own page under the tab bar. Every count and row is public data about
// the account, cached, so the tabs' links prefetch their pages.

const TABS: readonly WorkspaceTabSpec[] = [
  { label: "Received", path: "" },
  { label: "Given", path: "/given" },
  { label: "Endorsement lists", path: "/lists" },
];

async function loadCounts(did: string) {
  const [endorsements, { lists: indexedLists }, hasPendingResponses, hasPendingGiven] =
    await Promise.all([
      getEndorsements(did),
      listLists(did),
      hasPendingEntries("badgeResponses", did),
      hasPendingEntries("endorsementsGiven", did),
    ]);
  const [receivedPage, givenPage] = await Promise.all([
    hasPendingResponses ? listEndorsements(did, "received", true) : Promise.resolve(null),
    hasPendingGiven ? listEndorsements(did, "given") : Promise.resolve(null),
  ]);
  const [{ receivedCount, hiddenCount, given }, { items: lists }] = await Promise.all([
    hasPendingResponses || hasPendingGiven
      ? mergePendingEndorsementCounts(did, endorsements, receivedPage?.rows, givenPage?.rows)
      : Promise.resolve({ ...endorsements, hasPending: false }),
    mergePendingLists(did, indexedLists),
  ]);
  const totalReceived = receivedCount + hiddenCount;
  const shown = formatCount(receivedCount);
  const endorsementLists = lists.filter((list) => list.kind === "Endorsements").length;
  return [
    // The API's totals, the numbers the profile and the Overview give,
    // with the hidden ones beside them.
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
    >
      {children}
    </WorkspaceTabbedLayout>
  );
}
