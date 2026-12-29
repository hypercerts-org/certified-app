// Every personal settings page's frame: the access check, the header and the
// tabs.

import type { Metadata } from "next";
import { redirect, unstable_rethrow } from "next/navigation";
import { type ReactNode, Suspense } from "react";
import {
  getPersonalSettingsLayoutAccess,
  SettingsRowsSkeleton,
} from "@/components/settings/settings-access";
import { SettingsHashRedirect } from "@/components/settings/settings-hash-redirect";
import { SettingsHeader, SettingsHeaderSkeleton } from "@/components/settings/settings-header";
import { ProfileTabs, ProfileTabsSkeleton } from "@/components/ui/route-tabs";
import { getGroupSettingsHref, getWorkspaceHref } from "@/lib/navigation/routes";
import type { Did } from "@/lib/records/identifiers";
import { getSignInHref } from "@/lib/records/validate";
import { getActor } from "@/server/hypercerts/queries";
import { logError } from "@/server/telemetry/log";

export const ensureStatic = "shell";

export const metadata: Metadata = {
  title: { default: "Settings", template: "%s · Settings | Certified" },
  robots: { index: false },
};

const PERSONAL_TABS = [
  { label: "Account", href: "/settings" },
  { label: "Appearance", href: "/settings/appearance" },
];

/** v1 `/settings#…` links, sent straight to where each section lives now. */
function getLegacyHashes(did: Did): Record<string, string> {
  return {
    profile: `${getWorkspaceHref(did)}/profile`,
    appearance: "/settings/appearance",
    theme: "/settings/appearance",
    "app-passwords": "/settings",
    group: `${getWorkspaceHref(did)}/groups`,
    groups: `${getWorkspaceHref(did)}/groups`,
  };
}

async function PersonalSettingsHeader({ did }: { did: Did }) {
  const actor = await getActor(did).catch((err) => {
    unstable_rethrow(err);
    logError("[settings/layout] actor lookup failed", err, { did });
    return null;
  });
  const handle = actor?.handle ?? null;
  const avatarActor = {
    did,
    handle,
    displayName: actor?.displayName ?? "",
    avatarUrl: actor?.avatarUrl ?? null,
    isOrganization: actor?.isOrganization ?? false,
  };
  return <SettingsHeader title="Personal settings" actor={avatarActor} />;
}

async function PersonalSettingsGate({ children }: { children: ReactNode }) {
  const access = await getPersonalSettingsLayoutAccess();
  if (access.status === "signed-out") redirect(getSignInHref("/settings"));
  if (access.status === "self-group") redirect(getGroupSettingsHref(access.did));

  return (
    <div className="page">
      <Suspense fallback={<SettingsHeaderSkeleton title="Personal settings" />}>
        <PersonalSettingsHeader did={access.user.did} />
      </Suspense>
      <SettingsHashRedirect routes={getLegacyHashes(access.user.did)} />
      <ProfileTabs label="Settings sections" tabs={PERSONAL_TABS} />
      {children}
    </div>
  );
}

function PersonalSettingsShell() {
  return (
    <div className="page">
      <SettingsHeaderSkeleton title="Personal settings" />
      <ProfileTabsSkeleton labels={PERSONAL_TABS.map((t) => t.label)} />
      <SettingsRowsSkeleton rows={5} />
    </div>
  );
}

export default function PersonalSettingsLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<PersonalSettingsShell />}>
      <PersonalSettingsGate>{children}</PersonalSettingsGate>
    </Suspense>
  );
}
