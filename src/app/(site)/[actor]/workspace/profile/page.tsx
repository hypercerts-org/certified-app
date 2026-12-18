import type { l } from "@atproto/lex";
import { Button, Text } from "@hypercerts-org/ui-react";
import type { Metadata } from "next";
import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { PhoneHeaderAction } from "@/components/phone-header-action";
import { ProfileSettingsLoader } from "@/components/settings/profile-settings-loader";
import { SettingsRowsSkeleton } from "@/components/settings/settings-access";
import { SettingsGroup, SettingsRow, SettingsSection } from "@/components/settings/settings-frame";
import { SignInAgain } from "@/components/sign-out-form";
import { isOwnWorkspace, workspaceDid } from "@/components/workspace-access";
import { WorkspaceTitle } from "@/components/workspace-nav";
import { readOAuthSession, SessionUnavailableError } from "@/lib/auth/dal";
import { getActor } from "@/lib/hypercerts/queries";
import { logError } from "@/lib/log";
import { getMemberships, mayEditAccount } from "@/lib/memberships";
import { actorHref, workspaceHref } from "@/lib/routes";

export const metadata: Metadata = { title: "Profile", robots: { index: false } };

async function ViewPublicProfileAction({ params }: { params: Promise<{ actor: string }> }) {
  const did = await workspaceDid(params);
  if (!did) return null;
  const actor = await getActor(did).catch((err) => {
    unstable_rethrow(err);
    logError("[workspace/profile] actor lookup failed", err, { did });
    return null;
  });
  const href = actorHref({ did, handle: actor?.handle ?? null });
  return (
    <>
      <Button href={href} variant="secondary" size="sm" className="desktop-only">
        View public profile
      </Button>
      <PhoneHeaderAction>
        <Button href={href} variant="secondary" size="sm">
          View public profile
        </Button>
      </PhoneHeaderAction>
    </>
  );
}

async function ProfileEditor({ params }: { params: Promise<{ actor: string }> }) {
  const did = await workspaceDid(params);
  if (!did) return null; // no access: the workspace layout says why

  const [own, canEdit, actor, memberships] = await Promise.all([
    isOwnWorkspace(did),
    mayEditAccount(did),
    getActor(did).catch((err) => {
      unstable_rethrow(err);
      logError("[workspace/profile] actor lookup failed", err, { did });
      return null;
    }),
    getMemberships().catch((err) => {
      unstable_rethrow(err);
      if (!(err instanceof SessionUnavailableError)) {
        logError("[workspace/profile] membership lookup failed", err, { did });
      }
      return null;
    }),
  ]);
  const isSelfGroup = Array.isArray(memberships) && memberships.some((m) => m.groupDid === did);
  const isGroup = !own || isSelfGroup;

  if (!canEdit) {
    return (
      <SettingsSection>
        <SettingsGroup>
          <SettingsRow
            label="Profile editing"
            description="Public name, photo, banner, bio, and organization details."
          >
            <Text size="body-sm" tone="muted">
              Only group admins and the owner can edit this group&apos;s profile.
            </Text>
          </SettingsRow>
        </SettingsGroup>
      </SettingsSection>
    );
  }

  let session: Awaited<ReturnType<typeof readOAuthSession>>;
  try {
    session = await readOAuthSession();
  } catch (err) {
    unstable_rethrow(err);
    if (!(err instanceof SessionUnavailableError)) {
      logError("[workspace/profile] failed to restore session", err, { did });
    }
    return (
      <SettingsSection>
        <Text tone="muted">
          Your profile editor can&apos;t be loaded right now. Please try again shortly.
        </Text>
      </SettingsSection>
    );
  }

  if (session === null || session === "expired") {
    return (
      <SignInAgain path={`${workspaceHref(did)}/profile`}>
        Your sign-in has expired. Sign in again to edit this profile.
      </SignInAgain>
    );
  }

  return (
    <ProfileSettingsLoader
      session={session}
      repo={did as l.DidString}
      isGroup={isGroup}
      handlePromise={Promise.resolve(actor?.handle ?? null)}
    />
  );
}

/** Workspace → Profile: edit the account's public profile, with a link to view it live. */
export default function WorkspaceProfilePage({ params }: PageProps<"/[actor]/workspace/profile">) {
  return (
    <>
      <div className="work-page-head">
        <WorkspaceTitle>Profile</WorkspaceTitle>
        <Suspense fallback={null}>
          <ViewPublicProfileAction params={params} />
        </Suspense>
      </div>
      <Suspense fallback={<SettingsRowsSkeleton rows={6} />}>
        <ProfileEditor params={params} />
      </Suspense>
    </>
  );
}
