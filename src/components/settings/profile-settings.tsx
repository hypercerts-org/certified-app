"use client";

// The profile form: name, bio, website and pictures, plus the rows only
// organizations have.

import type { l } from "@atproto/lex";
import { Avatar, Button, Text } from "@hypercerts-org/ui-react";
import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { type ProfilePatch, saveOrganizationFields, saveProfileFields } from "@/actions/profile";
import { toAvatarProps } from "@/components/accounts/actor";
import { ArrowRight } from "@/components/icons";
import { createOptionalUrlRule } from "@/lib/forms/form-rules";
import type { Point } from "@/lib/forms/location-choice";
import { checkProfileField, profileLimits } from "@/lib/forms/profile-rules";
import { queryKeys } from "@/lib/query-keys";
import { isEmail } from "@/lib/records/validate";
import { toSafeUrl } from "@/lib/safe-url";
import type { SavedPlace } from "@/server/hypercerts/queries";
import type { OrganizationDetails, ProfileDetails } from "@/server/hypercerts/write/repo-reads";
import { NotSet, TextRow } from "./editable-row";
import {
  AdditionalLocationsRow,
  FoundedDateRow,
  LinksRow,
  LogoRow,
  OrganizationCallout,
  OrganizationTypeRow,
  PrimaryLocationRow,
  type SaveOrganization,
  VisibilityRow,
} from "./organization-profile-section";
import { ProfileMediaRow } from "./profile-media-row";
import { SettingsGroup } from "./settings-frame";

/**
 * A stored record and how to save it. Several rows edit the same record, so a save waits for the
 * one before and starts from the version that left: else it would be refused as out of date.
 */
function useSavedRecord<Stored>(initial: Stored) {
  const [stored, setStored] = useState(initial);
  const latest = useRef(initial);
  const previous = useRef<Promise<unknown>>(Promise.resolve());
  const saveNext = <Failure extends { ok: false }>(
    save: (stored: Stored) => Promise<{ ok: true; data: Stored } | Failure>,
  ) => {
    const saving = previous.current.then(async () => {
      const result = await save(latest.current);
      if (result.ok) {
        latest.current = result.data;
        setStored(result.data);
      }
      return result;
    });
    previous.current = saving.catch(() => {});
    return saving;
  };
  return [stored, saveNext] as const;
}

export function ProfileSettings({
  repo,
  handle,
  isGroup,
  initialProfile,
  initialOrganization,
  savedLocations,
  initialLocationName,
  initialLocationPoint,
}: {
  repo: l.DidString;
  handle: string | null;
  isGroup: boolean;
  initialProfile: ProfileDetails;
  initialOrganization: OrganizationDetails;
  savedLocations: SavedPlace[];
  initialLocationName: string | null;
  initialLocationPoint: Point | null;
}) {
  const queryClient = useQueryClient();
  const [profile, saveNextProfile] = useSavedRecord(initialProfile);
  const [organization, saveNextOrganization] = useSavedRecord(initialOrganization);
  const [places, setPlaces] = useState(savedLocations);
  const [showOrganizationFields, setShowOrganizationFields] = useState(
    isGroup || initialOrganization.exists,
  );
  const isOrganizationShape = isGroup || organization.exists || showOrganizationFields;

  const saveProfile = async (patch: ProfilePatch) => {
    const result = await saveNextProfile(({ cid }) =>
      saveProfileFields({ repo, expectedCid: cid, patch }),
    );
    if (!result.ok) return result;
    void queryClient.invalidateQueries({ queryKey: queryKeys.myOrganizations });
    return result;
  };

  const saveOrganization: SaveOrganization = async (patch) => {
    let before: (string | null)[] = [];
    const result = await saveNextOrganization((current) => {
      before = [current.locationUri, ...current.additionalLocationUris];
      return saveOrganizationFields({ repo, expectedCid: current.cid, patch });
    });
    if (!result.ok) return result;
    const { locationUri, additionalLocationUris } = result.data;
    const choice = patch.location ?? patch.addLocation;
    if (choice?.kind === "new") {
      // The place it just published: the one the organization didn't have before.
      const uri = [locationUri, ...additionalLocationUris].find((uri) => !before.includes(uri));
      if (uri) setPlaces((places) => [...places, { uri, name: choice.name, point: choice.point }]);
    }
    void queryClient.invalidateQueries({ queryKey: queryKeys.myOrganizations });
    return result;
  };

  const website = toSafeUrl(profile.website);

  const displayNameRow = (
    <TextRow
      label="Display name"
      description={
        isOrganizationShape
          ? "Public name shown across Certified."
          : "How your name appears across Certified."
      }
      limit={profileLimits.displayName.maxGraphemes}
      check={checkProfileField.displayName}
      placeholder={isOrganizationShape ? "Organization name" : "Your name"}
      value={profile.displayName}
      save={(displayName) => saveProfile({ displayName })}
    >
      {profile.displayName && <Text dir="auto">{profile.displayName}</Text>}
    </TextRow>
  );

  const bioRow = (
    <TextRow
      label="Bio"
      description="A short summary shown at the top of your profile."
      limit={profileLimits.description.maxGraphemes}
      check={checkProfileField.description}
      rows={4}
      placeholder="What you work on…"
      value={profile.description}
      save={(description) => saveProfile({ description })}
    >
      {profile.description && (
        <Text className="settings-multiline" dir="auto">
          {profile.description}
        </Text>
      )}
    </TextRow>
  );

  const photoRow = (
    <ProfileMediaRow
      cropPreset={isOrganizationShape ? "icon" : "avatar"}
      label={isOrganizationShape ? "Profile icon" : "Photo"}
      description={
        isOrganizationShape
          ? "Square symbol or brandmark shown next to your organization's name on profiles, cards, and maps. Recommended: 800 × 800 px (1:1)."
          : "Shown on your profile and next to your work. Recommended: 800 × 800 px (1:1)."
      }
      ariaLabel={isOrganizationShape ? "Upload organization profile icon" : "Upload profile photo"}
      hasImage={Boolean(profile.avatarUrl)}
      updatedToast={isOrganizationShape ? "Profile icon updated." : "Photo updated."}
      removedToast={isOrganizationShape ? "Profile icon removed." : "Photo removed."}
      save={(avatar) => saveProfile({ avatar })}
    >
      {isOrganizationShape ? (
        <div className="settings-org-icon-preview">
          {profile.avatarUrl ? (
            /* biome-ignore lint/performance/noImgElement: AT Protocol blob CDN image */
            <img
              src={profile.avatarUrl}
              alt=""
              className="settings-avatar-preview"
              data-organization=""
            />
          ) : (
            <Avatar
              {...toAvatarProps({
                did: repo,
                handle,
                displayName: profile.displayName,
                avatarUrl: null,
                isOrganization: true,
              })}
              size="lg"
            />
          )}
          <div className="settings-org-icon-meta">
            <Text as="span" size="body-sm" tone="ink" className="settings-org-icon-name" dir="auto">
              {profile.displayName || handle || "Organization name"}
            </Text>
            {handle && (
              <Text as="span" size="body-sm" tone="muted" className="settings-org-icon-handle">
                @{handle}
              </Text>
            )}
          </div>
        </div>
      ) : profile.avatarUrl ? (
        /* biome-ignore lint/performance/noImgElement: AT Protocol blob CDN image */
        <img src={profile.avatarUrl} alt="" className="settings-avatar-preview" />
      ) : (
        <Avatar
          {...toAvatarProps({
            did: repo,
            handle,
            displayName: profile.displayName,
            avatarUrl: null,
            isOrganization: false,
          })}
          size="lg"
        />
      )}
    </ProfileMediaRow>
  );

  const bannerRow = (
    <ProfileMediaRow
      cropPreset="banner"
      label="Banner"
      description="Wide cover image at the top of your profile. Recommended: 1500 × 500 px (3:1)."
      ariaLabel="Upload profile banner"
      hasImage={Boolean(profile.bannerUrl)}
      updatedToast="Banner updated."
      removedToast="Banner removed."
      save={(banner) => saveProfile({ banner })}
    >
      {profile.bannerUrl ? (
        /* biome-ignore lint/performance/noImgElement: AT Protocol blob CDN image */
        <img src={profile.bannerUrl} alt="" className="settings-banner-preview" />
      ) : (
        <NotSet />
      )}
    </ProfileMediaRow>
  );

  const websiteRow = (
    <TextRow
      label="Website"
      description="Your main website or homepage."
      fieldLabel="Website URL"
      type="url"
      placeholder="https://example.org"
      value={profile.website}
      check={createOptionalUrlRule(
        "Enter a valid website URL (for example, example.org or https://example.org).",
      )}
      save={(website) => saveProfile({ website })}
    >
      {website ? (
        <a href={website} target="_blank" rel="noopener noreferrer" className="break-anywhere">
          {profile.website}
        </a>
      ) : (
        profile.website && <Text className="break-anywhere">{profile.website}</Text>
      )}
    </TextRow>
  );

  if (!isOrganizationShape) {
    return (
      <>
        <SettingsGroup>
          {displayNameRow}
          {bioRow}
          {photoRow}
          {bannerRow}
          {websiteRow}
        </SettingsGroup>
        <OrganizationCallout onAddDetails={() => setShowOrganizationFields(true)} />
      </>
    );
  }

  return (
    <>
      <SettingsGroup
        title="About"
        action={
          !isGroup ? (
            <Button href="/settings" variant="ghost" size="sm">
              Turn into an organization account
              <ArrowRight size={14} aria-hidden />
            </Button>
          ) : undefined
        }
      >
        {displayNameRow}
        <TextRow
          label="Legal name"
          description="Registered or formal organization name."
          limit={profileLimits.legalName.maxGraphemes}
          check={checkProfileField.legalName}
          placeholder="Registered entity name"
          value={organization.legalName}
          save={(legalName) => saveOrganization({ legalName })}
        >
          {organization.legalName && <Text dir="auto">{organization.legalName}</Text>}
        </TextRow>
        {bioRow}
        <TextRow
          label="Description"
          description="Extended description shown on your profile."
          rows={6}
          placeholder="Describe your organization's mission and work…"
          readOnly={organization.longDescriptionReadOnly}
          check={checkProfileField.longDescription}
          value={organization.longDescription}
          save={(longDescription) => saveOrganization({ longDescription })}
        >
          {organization.longDescriptionReadOnly ? (
            <Text size="body-sm" tone="muted">
              Managed as a formatted document in another app; editing here is disabled to preserve
              its formatting.
            </Text>
          ) : (
            organization.longDescription && (
              <Text className="settings-multiline" dir="auto">
                {organization.longDescription}
              </Text>
            )
          )}
        </TextRow>
        <OrganizationTypeRow organization={organization} save={saveOrganization} />
        <FoundedDateRow organization={organization} save={saveOrganization} />
        <PrimaryLocationRow
          organization={organization}
          save={saveOrganization}
          places={places}
          shown={
            initialLocationName && organization.locationUri === initialOrganization.locationUri
              ? { name: initialLocationName, point: initialLocationPoint }
              : null
          }
          avatarUrl={profile.avatarUrl}
        />
        <AdditionalLocationsRow
          organization={organization}
          save={saveOrganization}
          places={places}
        />
        <VisibilityRow organization={organization} save={saveOrganization} />
      </SettingsGroup>

      <SettingsGroup title="Images">
        {photoRow}
        <LogoRow organization={organization} save={saveOrganization} />
        {bannerRow}
      </SettingsGroup>

      <SettingsGroup title="Contact & links">
        {websiteRow}
        <LinksRow organization={organization} save={saveOrganization} />
        <TextRow
          label="Public email"
          description="Shown publicly on your profile for inquiries."
          fieldLabel="Public contact email"
          fieldDescription="Visible to everyone, separate from your private sign-in email."
          type="email"
          placeholder="hello@example.org"
          value={organization.publicEmail}
          check={({ value }) =>
            value && !isEmail(value) ? "Enter a valid public email address." : undefined
          }
          save={(publicEmail) => saveOrganization({ publicEmail })}
        >
          {isEmail(organization.publicEmail) ? (
            <a href={`mailto:${organization.publicEmail}`} className="break-anywhere">
              {organization.publicEmail}
            </a>
          ) : (
            organization.publicEmail && (
              <Text className="break-anywhere">{organization.publicEmail}</Text>
            )
          )}
        </TextRow>
      </SettingsGroup>
    </>
  );
}
