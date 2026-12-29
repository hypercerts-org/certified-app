// /[actor]/workspace/badges/awarded: the badges the workspace's account
// awarded, and what each recipient answered.

import type { Metadata } from "next";
import { Suspense } from "react";
import { BadgeListSkeleton } from "@/components/badges/badges";
import { getWorkspaceDid } from "@/components/workspace/workspace-access";
import { AwardedBadges } from "@/components/workspace/workspace-badges";
import { getAwardedBadges, getYourBadges } from "@/server/hypercerts/queries";

export const metadata: Metadata = { title: "Badges awarded", robots: { index: false } };

async function Content({ params }: { params: Promise<{ actor: string }> }) {
  const did = await getWorkspaceDid(params);
  if (!did) return null; // no access: the workspace layout says why
  const [created, awarded] = await Promise.all([getYourBadges(did), getAwardedBadges(did)]);
  return <AwardedBadges repo={did} created={created} badges={awarded.badges} />;
}

export default function Page({ params }: PageProps<"/[actor]/workspace/badges/awarded">) {
  return (
    <Suspense fallback={<BadgeListSkeleton />}>
      <Content params={params} />
    </Suspense>
  );
}
