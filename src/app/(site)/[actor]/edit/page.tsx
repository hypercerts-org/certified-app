// /[actor]/edit: an old address, sent on to the workspace's Profile page.

import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { SettingsRowsSkeleton } from "@/components/settings/settings-access";
import { getWorkspaceHref } from "@/lib/navigation/routes";
import { decodeOrNull, getSignInHref, isDid } from "@/lib/records/validate";
import { getUser } from "@/server/auth/dal";

export const ensureStatic = "shell";

export const metadata: Metadata = { title: "Edit profile", robots: { index: false } };

async function RedirectToWorkspaceProfile({
  params,
}: Pick<PageProps<"/[actor]/edit">, "params">): Promise<never> {
  const did = decodeOrNull((await params).actor);
  if (!did || !isDid(did)) notFound();
  const user = await getUser();
  if (!user) redirect(getSignInHref(`/${did}/edit`));
  redirect(`${getWorkspaceHref(did)}/profile`);
}

export default function EditProfilePage(props: PageProps<"/[actor]/edit">) {
  return (
    <div className="page">
      <Suspense fallback={<SettingsRowsSkeleton rows={4} />}>
        <RedirectToWorkspaceProfile params={props.params} />
      </Suspense>
    </div>
  );
}
