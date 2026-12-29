// Every organization settings page's frame: the access check, the header and
// the tabs.

import type { l } from "@atproto/lex";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { type ReactNode, Suspense } from "react";
import {
  groupSettingsLayoutAccess,
  loadGroupIdentity,
  ROLE_PHRASE,
  resolveGroupParam,
  SettingsAccessFallback,
  SettingsRowsSkeleton,
} from "@/components/settings/settings-access";
import { SettingsHashRedirect } from "@/components/settings/settings-hash-redirect";
import { SettingsHeader, SettingsHeaderSkeleton } from "@/components/settings/settings-header";
import { type ProfileTab, ProfileTabs } from "@/components/ui/route-tabs";
import { getWorkspaceHref } from "@/lib/navigation/routes";
import { getSignInHref } from "@/lib/records/validate";

export const ensureStatic = "shell";

export const metadata: Metadata = {
  title: { default: "Organization settings", template: "%s · Organization settings | Certified" },
  robots: { index: false },
};

async function GroupSettingsHeader({ groupDid, role }: { groupDid: l.DidString; role: string }) {
  const { name, handle, actor } = await loadGroupIdentity(groupDid);
  const avatarActor = {
    did: groupDid,
    handle,
    displayName: actor?.displayName ?? name,
    avatarUrl: actor?.avatarUrl ?? null,
    isOrganization: true,
  };
  return (
    <SettingsHeader
      title="Organization settings"
      actor={avatarActor}
      note={ROLE_PHRASE[role] ?? "You belong to this organization."}
    />
  );
}

async function GroupSettingsGate({
  params,
  children,
}: {
  params: Promise<{ actor: string }>;
  children: ReactNode;
}) {
  const { actor: address } = await params;
  const groupDid = await resolveGroupParam(address);
  // The tabs under the address this page was opened at (its DID, or its
  // handle), so the open tab shows as selected either way.
  const base = `/${address}/settings`;
  const access = await groupSettingsLayoutAccess(groupDid);

  if (access.status === "signed-out") redirect(getSignInHref(base));
  if (access.status === "personal-account") redirect("/settings");
  if (access.status !== "ok") {
    return <SettingsAccessFallback kind={access.status} path={base} groupDid={groupDid} />;
  }

  const tabs: ProfileTab[] = [
    { label: "Account", href: base },
    ...(access.isSelfOwned ? [{ label: "Appearance", href: `${base}/appearance` }] : []),
  ];

  const legacyHashes: Record<string, string> = {
    profile: `${getWorkspaceHref(groupDid)}/profile`,
    activity: `${getWorkspaceHref(groupDid)}/members/activity`,
    ...(access.isSelfOwned
      ? { appearance: `${base}/appearance`, theme: `${base}/appearance` }
      : {}),
  };

  return (
    <div className="page">
      <Suspense fallback={<SettingsHeaderSkeleton title="Organization settings" />}>
        <GroupSettingsHeader groupDid={groupDid} role={access.role} />
      </Suspense>
      <SettingsHashRedirect routes={legacyHashes} />
      {tabs.length > 1 && <ProfileTabs label="Organization settings sections" tabs={tabs} />}
      {children}
    </div>
  );
}

function GroupSettingsShell() {
  return (
    <div className="page">
      <SettingsHeaderSkeleton title="Organization settings" />
      <SettingsRowsSkeleton rows={4} />
    </div>
  );
}

export default function GroupSettingsLayout({
  children,
  params,
}: LayoutProps<"/[actor]/settings">) {
  return (
    <Suspense fallback={<GroupSettingsShell />}>
      <GroupSettingsGate params={params}>{children}</GroupSettingsGate>
    </Suspense>
  );
}
