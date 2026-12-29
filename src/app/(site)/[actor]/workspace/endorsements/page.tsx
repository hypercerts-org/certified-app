// /[actor]/workspace/endorsements: endorsements the workspace's account
// received, hidden ones included.

import type { Metadata } from "next";
import { Suspense } from "react";
import { getWorkspaceDid } from "@/components/workspace/workspace-access";
import {
  EndorsementRowsSkeleton,
  ReceivedEndorsements,
} from "@/components/workspace/workspace-endorsements";
import { getActorHref } from "@/lib/navigation/routes";
import { getHandle } from "@/server/external/identity";
import { getEndorsements } from "@/server/hypercerts/queries";

export const metadata: Metadata = { title: "Endorsements", robots: { index: false } };

async function Received({ params }: { params: Promise<{ actor: string }> }) {
  const did = await getWorkspaceDid(params);
  if (!did) return null; // no access: the workspace layout says why
  const [page, handle] = await Promise.all([
    getEndorsements(did, "received", true),
    getHandle(did),
  ]);
  return <ReceivedEndorsements repo={did} page={page} profile={getActorHref({ did, handle })} />;
}

export default function ReceivedPage({ params }: PageProps<"/[actor]/workspace/endorsements">) {
  return (
    <Suspense fallback={<EndorsementRowsSkeleton />}>
      <Received params={params} />
    </Suspense>
  );
}
