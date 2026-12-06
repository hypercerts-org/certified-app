import type { Metadata } from "next";
import { Suspense } from "react";
import { BadgeListSkeleton } from "@/components/badges";
import { PendingSync } from "@/components/pending-sync";
import { workspaceDid } from "@/components/workspace-access";
import { AwardedBadges } from "@/components/workspace-badges";
import { mergePendingBadgeAwards, mergePendingBadgeDefs } from "@/lib/hypercerts/pending-writes";
import { getAwardedBadges, getYourBadges } from "@/lib/hypercerts/queries";

export const metadata: Metadata = { title: "Badges awarded", robots: { index: false } };

async function Content({ params }: { params: Promise<{ actor: string }> }) {
  const did = await workspaceDid(params);
  if (!did) return null; // no access: the workspace layout says why
  const [created, awarded] = await Promise.all([getYourBadges(did), getAwardedBadges(did)]);
  const [mergedDefs, mergedAwards] = await Promise.all([
    mergePendingBadgeDefs(did, created),
    mergePendingBadgeAwards(did, awarded.badges),
  ]);
  return (
    <>
      <PendingSync
        active={mergedDefs.hasPending || mergedAwards.hasPending}
        repo={did}
        bucket="badgeDefs"
      />
      <AwardedBadges repo={did} created={mergedDefs.items} badges={mergedAwards.items} />
    </>
  );
}

/** The badges the workspace's account awarded, and what each recipient answered. */
export default function Page({ params }: PageProps<"/[actor]/workspace/badges/awarded">) {
  return (
    <Suspense fallback={<BadgeListSkeleton />}>
      <Content params={params} />
    </Suspense>
  );
}
