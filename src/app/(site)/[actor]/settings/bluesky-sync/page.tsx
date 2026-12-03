import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { SettingsRowsSkeleton } from "@/components/settings/settings-access";

export const metadata: Metadata = { title: "Social graph" };

async function RedirectToGroupAccount({
  params,
}: {
  params: Promise<{ actor: string }>;
}): Promise<never> {
  const { actor } = await params;
  redirect(`/${actor}/settings#social-graph`);
}

export default function GroupBlueskySyncSettingsPage({
  params,
}: PageProps<"/[actor]/settings/bluesky-sync">) {
  return (
    <Suspense fallback={<SettingsRowsSkeleton rows={2} />}>
      <RedirectToGroupAccount params={params} />
    </Suspense>
  );
}
