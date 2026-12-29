// Reads the profile from its server (PDS) for the profile form.

import type { l } from "@atproto/lex";
import type { OAuthSession } from "@atproto/oauth-client-node";
import { Text } from "@hypercerts-org/ui-react";
import { unstable_rethrow } from "next/navigation";
import { ProfileSettings } from "@/components/settings/profile-settings";
import { SettingsSection } from "@/components/settings/settings-frame";
import { getActorPlace, getSavedPlaces } from "@/server/hypercerts/queries";
import {
  getEditableRepository,
  readOrganizationDetails,
  readProfileDetails,
} from "@/server/hypercerts/write/repo-reads";
import { logError } from "@/server/telemetry/log";

/** Shared server loader for `/settings/profile` and `/[actor]/settings/profile`. */
export async function ProfileSettingsLoader({
  session,
  repo,
  isGroup,
  handlePromise,
}: {
  session: OAuthSession;
  repo: l.DidString;
  isGroup: boolean;
  handlePromise: Promise<string | null>;
}) {
  try {
    const repository = await getEditableRepository(session, repo);
    if (!repository) {
      return (
        <SettingsSection>
          <Text tone="muted">
            {isGroup
              ? "Only group admins and the owner can edit this group's profile."
              : "You don't have permission to edit this profile."}
          </Text>
        </SettingsSection>
      );
    }

    const [profile, organization, savedLocations, place, handle] = await Promise.all([
      readProfileDetails(repository),
      readOrganizationDetails(repository),
      getSavedPlaces(repo).catch((err) => {
        unstable_rethrow(err);
        logError("[settings/profile] saved places lookup failed", err, { repo });
        return [];
      }),
      getActorPlace(repo).catch((err) => {
        unstable_rethrow(err);
        logError("[settings/profile] actor place lookup failed", err, { repo });
        return null;
      }),
      handlePromise,
    ]);

    return (
      <SettingsSection>
        <ProfileSettings
          repo={repo}
          handle={handle}
          isGroup={isGroup}
          initialProfile={profile}
          initialOrganization={organization}
          savedLocations={savedLocations}
          initialLocationName={place?.short ?? null}
          initialLocationPoint={place?.point ?? null}
        />
      </SettingsSection>
    );
  } catch (err) {
    unstable_rethrow(err);
    logError(
      isGroup ? "[group-settings] profile load failed" : "[settings] profile load failed",
      err,
      {
        repo,
      },
    );
    return (
      <SettingsSection>
        <Text tone="muted">
          {isGroup
            ? "This group's profile can't be loaded right now. Please try again shortly."
            : "This profile can't be loaded right now. Please try again shortly."}
        </Text>
      </SettingsSection>
    );
  }
}
