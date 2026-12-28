"use client";

// The profile form: name, bio, website and pictures, plus the rows only
// organizations have.

import { Avatar, Button, Text } from "@hypercerts-org/ui-react";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { saveOrganizationField, saveProfileField } from "@/actions/profile";
import { avatarOf } from "@/components/accounts/actor";
import { ArrowRight } from "@/components/icons";
import type { Point } from "@/lib/forms/location-choice";
import { queryKeys } from "@/lib/query-keys";
import { isEmail } from "@/lib/records/validate";
import { normalizeUrl, safeUrl } from "@/lib/safe-url";
import type { SavedPlace } from "@/server/hypercerts/queries";
import type { OrganizationDetails, ProfileDetails } from "@/server/hypercerts/write/repo-reads";
import { NotSet, TextRow } from "./editable-row";
import {
  AdditionalLocationsRow,
  FoundedDateRow,
  LinksRow,
  OrganizationCallout,
  OrganizationTypeRow,
  PrimaryLocationRow,
  type SaveOrganization,
  VisibilityRow,
} from "./organization-profile-section";
import { ProfileMediaRow } from "./profile-media-row";
import { SettingsGroup } from "./settings-frame";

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
  repo: string;
  handle: string | null;
  isGroup: boolean;
  initialProfile: ProfileDetails;
  initialOrganization: OrganizationDetails;
  savedLocations: SavedPlace[];
  initialLocationName: string | null;
  initialLocationPoint: Point | null;
}) {
  const queryClient = useQueryClient();
  const [profile, setProfile] = useState(initialProfile);
  const [org, setOrg] = useState(initialOrganization);
  const [places, setPlaces] = useState(savedLocations);
  const [showOrgFields, setShowOrgFields] = useState(isGroup || initialOrganization.exists);
  const isOrgShape = isGroup || org.exists || showOrgFields;

  const saveProfile = async (patch: Parameters<typeof saveProfileField>[0]["patch"]) => {
    const result = await saveProfileField({ repo, expectedCid: profile.cid, patch });
    if (!result.ok) return result;
    setProfile(result.data);
    void queryClient.invalidateQueries({ queryKey: queryKeys.myOrganizations });
    return result;
  };

  const saveOrganization: SaveOrganization = async (patch) => {
    const result = await saveOrganizationField({ repo, expectedCid: org.cid, patch });
    if (!result.ok) return result;
    const { locationUri, additionalLocationUris } = result.data;
    const choice = patch.locationChoice ?? patch.addAdditionalLocationChoice;
    if (choice?.kind === "new") {
      // The place it just published: the one the organization didn't have before.
      const before = [org.locationUri, ...org.additionalLocationUris];
      const uri = [locationUri, ...additionalLocationUris].find((uri) => !before.includes(uri));
      if (uri) setPlaces([...places, { uri, name: choice.name, point: choice.point }]);
    }
    setOrg(result.data);
    void queryClient.invalidateQueries({ queryKey: queryKeys.myOrganizations });
    return result;
  };

  const website = safeUrl(profile.website);

  const displayNameRow = (
    <TextRow
      label="Display name"
      description={
        isOrgShape
          ? "Public name shown across Certified."
          : "How your name appears across Certified."
      }
      maxLength={640}
      limit={64}
      placeholder={isOrgShape ? "Organization name" : "Your name"}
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
      limit={256}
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
      repo={repo}
      slot="avatar"
      cropPreset={isOrgShape ? "icon" : "avatar"}
      expectedCid={profile.cid}
      label={isOrgShape ? "Profile icon" : "Photo"}
      description={
        isOrgShape
          ? "Square symbol or brandmark shown next to your organization's name on profiles, cards, and maps. Recommended: 800 × 800 px (1:1)."
          : "Shown on your profile and next to your work. Recommended: 800 × 800 px (1:1)."
      }
      ariaLabel={isOrgShape ? "Upload organization profile icon" : "Upload profile photo"}
      hasImage={Boolean(profile.avatarUrl)}
      updatedToast={isOrgShape ? "Profile icon updated." : "Photo updated."}
      removedToast={isOrgShape ? "Profile icon removed." : "Photo removed."}
      onChange={({ cid, url }) => setProfile((prev) => ({ ...prev, cid, avatarUrl: url }))}
    >
      {isOrgShape ? (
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
              {...avatarOf({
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
          {...avatarOf({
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
      repo={repo}
      slot="banner"
      expectedCid={profile.cid}
      label="Banner"
      description="Wide cover image at the top of your profile. Recommended: 1500 × 500 px (3:1)."
      ariaLabel="Upload profile banner"
      hasImage={Boolean(profile.bannerUrl)}
      updatedToast="Banner updated."
      removedToast="Banner removed."
      onChange={({ cid, url }) => setProfile((prev) => ({ ...prev, cid, bannerUrl: url }))}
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
      problem={(website) =>
        website && !normalizeUrl(website)
          ? "Enter a valid website URL (for example, example.org or https://example.org)."
          : undefined
      }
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

  if (!isOrgShape) {
    return (
      <>
        <SettingsGroup>
          {displayNameRow}
          {bioRow}
          {photoRow}
          {bannerRow}
          {websiteRow}
        </SettingsGroup>
        <OrganizationCallout onAddDetails={() => setShowOrgFields(true)} />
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
          limit={256}
          placeholder="Registered entity name"
          value={org.legalName}
          save={(legalName) => saveOrganization({ legalName })}
        >
          {org.legalName && <Text dir="auto">{org.legalName}</Text>}
        </TextRow>
        {bioRow}
        <TextRow
          label="Description"
          description="Extended description shown on your profile."
          rows={6}
          placeholder="Describe your organization's mission and work…"
          readOnly={org.longDescriptionReadOnly}
          value={org.longDescription}
          save={(longDescription) => saveOrganization({ longDescription })}
        >
          {org.longDescriptionReadOnly ? (
            <Text size="body-sm" tone="muted">
              Managed as a formatted document in another app; editing here is disabled to preserve
              its formatting.
            </Text>
          ) : (
            org.longDescription && (
              <Text className="settings-multiline" dir="auto">
                {org.longDescription}
              </Text>
            )
          )}
        </TextRow>
        <OrganizationTypeRow org={org} save={saveOrganization} />
        <FoundedDateRow org={org} save={saveOrganization} />
        <PrimaryLocationRow
          org={org}
          save={saveOrganization}
          places={places}
          shown={
            initialLocationName && org.locationUri === initialOrganization.locationUri
              ? { name: initialLocationName, point: initialLocationPoint }
              : null
          }
          avatarUrl={profile.avatarUrl}
        />
        <AdditionalLocationsRow org={org} save={saveOrganization} places={places} />
        <VisibilityRow org={org} save={saveOrganization} />
      </SettingsGroup>

      <SettingsGroup title="Images">
        {photoRow}
        <ProfileMediaRow
          repo={repo}
          slot="logo"
          expectedCid={org.cid}
          label="Full logo"
          description="Optional horizontal logo or wordmark (with your name included), used in partner listings and apps where your logo stands alone. Transparent PNG or WebP, up to 1200 px wide."
          ariaLabel="Upload full organization logo"
          hasImage={Boolean(org.logoUrl)}
          updatedToast="Full logo updated."
          removedToast="Full logo removed."
          onChange={({ cid, url }) => {
            setOrg({ ...org, exists: url !== null || org.exists, cid, logoUrl: url });
          }}
        >
          {org.logoUrl ? (
            /* biome-ignore lint/performance/noImgElement: AT Protocol blob CDN image */
            <img src={org.logoUrl} alt="" className="settings-logo-preview" />
          ) : (
            <NotSet />
          )}
        </ProfileMediaRow>
        {bannerRow}
      </SettingsGroup>

      <SettingsGroup title="Contact & links">
        {websiteRow}
        <LinksRow org={org} save={saveOrganization} />
        <TextRow
          label="Public email"
          description="Shown publicly on your profile for inquiries."
          fieldLabel="Public contact email"
          fieldDescription="Visible to everyone, separate from your private sign-in email."
          type="email"
          placeholder="hello@example.org"
          value={org.publicEmail}
          problem={(email) =>
            email && !isEmail(email) ? "Enter a valid public email address." : undefined
          }
          save={(publicEmail) => saveOrganization({ publicEmail })}
        >
          {isEmail(org.publicEmail) ? (
            <a href={`mailto:${org.publicEmail}`} className="break-anywhere">
              {org.publicEmail}
            </a>
          ) : (
            org.publicEmail && <Text className="break-anywhere">{org.publicEmail}</Text>
          )}
        </TextRow>
      </SettingsGroup>
    </>
  );
}
