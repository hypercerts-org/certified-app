// /[actor]/workspace/endorsements: endorsements the workspace's account
// received, hidden ones included.

import type { Metadata } from "next";
import { Suspense } from "react";
import { workspaceDid } from "@/components/workspace/workspace-access";
import {
  EndorsementRowsSkeleton,
  ReceivedEndorsements,
} from "@/components/workspace/workspace-endorsements";
import { actorHref } from "@/lib/navigation/routes";
import { getHandle } from "@/server/external/identity";
import { listEndorsements } from "@/server/hypercerts/queries";

export const metadata: Metadata = { title: "Endorsements", robots: { index: false } };

async function Received({ params }: { params: Promise<{ actor: string }> }) {
  const did = await workspaceDid(params);
  if (!did) return null; // no access: the workspace layout says why
  const [page, handle] = await Promise.all([
    listEndorsements(did, "received", true),
    getHandle(did),
  ]);
  return <ReceivedEndorsements repo={did} page={page} profile={actorHref({ did, handle })} />;
}

export default function ReceivedPage({ params }: PageProps<"/[actor]/workspace/endorsements">) {
  return (
    <Suspense fallback={<EndorsementRowsSkeleton />}>
      <Received params={params} />
    </Suspense>
  );
}
