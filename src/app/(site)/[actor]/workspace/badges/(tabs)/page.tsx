// /[actor]/workspace/badges: badges awarded to the workspace's account:
// awaiting its response first.

import type { Metadata } from "next";
import { Suspense } from "react";
import { BadgeListSkeleton } from "@/components/badges/badges";
import { getWorkspaceDid } from "@/components/workspace/workspace-access";
import { ReceivedBadges } from "@/components/workspace/workspace-badges";
import { getBadges, getRejectedBadges } from "@/server/hypercerts/queries";

export const metadata: Metadata = { title: "Badges received", robots: { index: false } };

async function Content({ params }: { params: Promise<{ actor: string }> }) {
  const did = await getWorkspaceDid(params);
  if (!did) return null; // no access: the workspace layout says why
  const [{ awaiting, accepted }, rejected] = await Promise.all([
    getBadges(did),
    getRejectedBadges(did),
  ]);
  return <ReceivedBadges repo={did} badges={[...awaiting, ...accepted, ...rejected]} />;
}

export default function Page({ params }: PageProps<"/[actor]/workspace/badges">) {
  return (
    <Suspense fallback={<BadgeListSkeleton />}>
      <Content params={params} />
    </Suspense>
  );
}
