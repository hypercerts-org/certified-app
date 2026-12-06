import type { Metadata } from "next";
import { Suspense } from "react";
import { PendingSync } from "@/components/pending-sync";
import { workspaceDid } from "@/components/workspace-access";
import { EndorsementRowsSkeleton, ReceivedEndorsements } from "@/components/workspace-endorsements";
import { mergePendingReceivedEndorsements } from "@/lib/hypercerts/pending-writes";
import { listEndorsements } from "@/lib/hypercerts/queries";
import { getHandle } from "@/lib/identity";
import { actorHref } from "@/lib/routes";

export const metadata: Metadata = { title: "Endorsements", robots: { index: false } };

async function Received({ params }: { params: Promise<{ actor: string }> }) {
  const did = await workspaceDid(params);
  if (!did) return null; // no access: the workspace layout says why
  const [page, handle] = await Promise.all([
    listEndorsements(did, "received", true),
    getHandle(did),
  ]);
  const { rows, hasPending } = await mergePendingReceivedEndorsements(did, page.rows);
  return (
    <>
      <PendingSync active={hasPending} repo={did} bucket="badgeResponses" />
      <ReceivedEndorsements
        repo={did}
        page={{ ...page, rows }}
        profile={actorHref({ did, handle })}
      />
    </>
  );
}

/** Endorsements the workspace's account received, hidden ones included. */
export default function ReceivedPage({ params }: PageProps<"/[actor]/workspace/endorsements">) {
  return (
    <Suspense fallback={<EndorsementRowsSkeleton />}>
      <Received params={params} />
    </Suspense>
  );
}
