// /[actor]/workspace/lists: the account's lists, to open and manage.

import { Text } from "@hypercerts-org/ui-react";
import { ListChecks } from "@hypercerts-org/ui-react/icons";
import type { Metadata } from "next";
import { Suspense } from "react";
import { NewListDialog } from "@/components/lists/list-dialogs";
import { ListGroupsSkeleton } from "@/components/profile/profile-lists";
import { Empty } from "@/components/ui/empty";
import { getWorkspaceDid } from "@/components/workspace/workspace-access";
import { WorkspaceListsTable } from "@/components/workspace/workspace-endorsements";
import {
  RecognitionTabs,
  WorkspaceSectionHead,
} from "@/components/workspace/workspace-section-head";
import { getWorkspaceHref } from "@/lib/navigation/routes";
import { getLists } from "@/server/hypercerts/queries";

// Workspace → Lists: the account's lists as its profile shows them, grouped by
// what they hold, each leading to the page where it is managed. New list asks
// what the list will hold.

export const metadata: Metadata = { title: "Lists", robots: { index: false } };

async function Lists({ params }: { params: Promise<{ actor: string }> }) {
  const did = await getWorkspaceDid(params);
  if (!did) return null; // no access: the workspace layout says why
  const { lists, more } = await getLists(did);
  if (lists.length === 0) {
    return (
      <Empty
        icon={ListChecks}
        title="No lists yet"
        description="A list gathers projects, accounts, endorsements, or badges to show together on the profile, like a funding round's applicants."
      />
    );
  }
  return (
    <>
      <WorkspaceListsTable lists={lists} base={`${getWorkspaceHref(did)}/lists`} showType />
      {more && (
        <Text size="body-sm" tone="muted">
          Showing the latest {lists.length}.
        </Text>
      )}
    </>
  );
}

async function NewListAction({ params }: { params: Promise<{ actor: string }> }) {
  const did = await getWorkspaceDid(params);
  if (!did) return null;
  return <NewListDialog repo={did} />;
}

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
        phoneAction={false}
      />
      <Suspense fallback={<ListGroupsSkeleton />}>
        <Lists params={params} />
      </Suspense>
    </>
  );
}
