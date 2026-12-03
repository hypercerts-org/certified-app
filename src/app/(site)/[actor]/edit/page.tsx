import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { SettingsRowsSkeleton } from "@/components/settings/settings-access";
import { getUser } from "@/lib/auth/dal";
import { workspaceHref } from "@/lib/routes";
import { isDid, safeDecode, signInHref } from "@/lib/validate";

export const ensureStatic = "shell";

export const metadata: Metadata = { title: "Edit profile", robots: { index: false } };

async function RedirectToWorkspaceProfile({
  params,
}: Pick<PageProps<"/[actor]/edit">, "params">): Promise<never> {
  const did = safeDecode((await params).actor);
  if (!did || !isDid(did)) notFound();
  const user = await getUser();
  if (!user) redirect(signInHref(`/${did}/edit`));
  redirect(`${workspaceHref(did)}/profile`);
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
