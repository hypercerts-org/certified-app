import { Text } from "@hypercerts-org/ui-react";
import { ListChecks } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";
import { Empty } from "@/components/empty";
import { NewListDialog } from "@/components/list-dialogs";
import { PendingSync } from "@/components/pending-sync";
import { ListGroupsSkeleton } from "@/components/profile-lists";
import { workspaceDid } from "@/components/workspace-access";
import { WorkspaceListsTable } from "@/components/workspace-endorsements";
import { RecognitionTabs, WorkspaceSectionHead } from "@/components/workspace-section-head";
import { mergePendingLists } from "@/lib/hypercerts/pending-writes";
import { listLists } from "@/lib/hypercerts/queries";
import { workspaceHref } from "@/lib/routes";

// Workspace → Lists: the account's lists as its profile shows them, grouped by
// what they hold, each leading to the page where it is managed. New list asks
// what the list will hold.

export const metadata: Metadata = { title: "Lists", robots: { index: false } };

async function Lists({ params }: { params: Promise<{ actor: string }> }) {
  const did = await workspaceDid(params);
  if (!did) return null; // no access: the workspace layout says why
  const { lists: indexedLists, more } = await listLists(did);
  const { items: lists, hasPending } = await mergePendingLists(did, indexedLists);
  if (lists.length === 0) {
    return (
      <>
        <PendingSync active={hasPending} repo={did} bucket="lists" />
        <Empty
          icon={ListChecks}
          title="No lists yet"
          description="A list gathers projects, accounts, endorsements, or badges to show together on the profile, like a funding round's applicants."
        />
      </>
    );
  }
  return (
    <>
      <PendingSync active={hasPending} repo={did} bucket="lists" />
      <WorkspaceListsTable lists={lists} base={`${workspaceHref(did)}/lists`} showType />
      {more && (
        <Text size="body-sm" tone="muted">
          Showing the latest {lists.length}.
        </Text>
      )}
    </>
  );
}

async function NewListAction({ params }: { params: Promise<{ actor: string }> }) {
  const did = await workspaceDid(params);
  if (!did) return null;
  return <NewListDialog repo={did} />;
}

/** The workspace account's lists, to open and manage. */
export default function ListsPage({ params }: PageProps<"/[actor]/workspace/lists">) {
  return (
    <>
      <WorkspaceSectionHead
        title="Recognition"
        tabs={<RecognitionTabs />}
        action={
          <Suspense fallback={null}>
            <NewListAction params={params} />
          </Suspense>
        }
      />
      <Suspense fallback={<ListGroupsSkeleton />}>
        <Lists params={params} />
      </Suspense>
    </>
  );
}
