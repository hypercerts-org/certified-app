"use client";

// The profile form: name, bio, website and pictures, plus the rows only
// organizations have.

import { Avatar, Button, Text } from "@hypercerts-org/ui-react";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { saveProfileField } from "@/actions/profile";
import { avatarOf } from "@/components/accounts/actor";
import { ArrowRight } from "@/components/icons";
import type { Point } from "@/lib/forms/location-choice";
import { queryKeys } from "@/lib/query-keys";
import { safeUrl } from "@/lib/safe-url";
import type { SavedPlace } from "@/server/hypercerts/queries";
import type { OrganizationDetails, ProfileDetails } from "@/server/hypercerts/write/repo-reads";
import { OrganizationCallout, useOrganizationRows } from "./organization-profile-section";
import { NotSet, ProfileMediaRow, TextSettingsRow } from "./profile-media-row";
import { SettingsGroup } from "./settings-frame";

type ProfileEditableRow = "displayName" | "description" | "website";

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
  const [showOrgFields, setShowOrgFields] = useState(isGroup || initialOrganization.exists);
  const [editing, setEditing] = useState<ProfileEditableRow | null>(null);
  const [saving, setSaving] = useState(false);
  const [rowError, setRowError] = useState<string | null>(null);
  const [textDraft, setTextDraft] = useState("");

  const isOrgShape = isGroup || org.exists || showOrgFields;

  const cancelEdit = () => {
    setEditing(null);
    setRowError(null);
  };

  const orgEditor = useOrganizationRows({
    repo,
    organization: org,
    onOrganizationChange: setOrg,
    savedLocations,
    initialLocationName,
    initialLocationPoint,
    avatarUrl: profile.avatarUrl,
    onOpenEdit: cancelEdit,
  });

  const openEdit = (row: ProfileEditableRow) => {
    orgEditor.cancelEdit();
    setRowError(null);
    setEditing(row);
    switch (row) {
      case "displayName":
        setTextDraft(profile.displayName);
        break;
      case "description":
        setTextDraft(profile.description);
        break;
      case "website":
        setTextDraft(profile.website);
        break;
    }
  };

  const submitProfilePatch = async (
    patch: Parameters<typeof saveProfileField>[0]["patch"],
    successMessage: string,
  ) => {
    setSaving(true);
    setRowError(null);
    try {
      const result = await saveProfileField({
        repo,
        expectedCid: profile.cid,
        patch,
      });
      if (!result.ok) {
        setRowError(result.message);
        return;
      }
      setProfile(result.data);
      setEditing(null);
      toast.success(successMessage);
      void queryClient.invalidateQueries({ queryKey: queryKeys.myOrganizations });
    } catch {
      setRowError("Couldn't confirm whether your changes were saved. Reload to check.");
    } finally {
      setSaving(false);
    }
  };

  const safeWebsite = profile.website ? safeUrl(profile.website) : null;

  const displayNameRow = (
    <TextSettingsRow
      label="Display name"
      description={
        isOrgShape
          ? "Public name shown across Certified."
          : "How your name appears across Certified."
      }
      maxLength={640}
      characterLimit={64}
      placeholder={isOrgShape ? "Organization name" : "Your name"}
      editing={editing === "displayName"}
      saving={saving}
      draft={textDraft}
      error={rowError}
      onDraftChange={setTextDraft}
      onEdit={() => openEdit("displayName")}
      onCancel={cancelEdit}
      onSubmit={() => void submitProfilePatch({ displayName: textDraft }, "Display name saved.")}
    >
      {profile.displayName ? <Text dir="auto">{profile.displayName}</Text> : <NotSet />}
    </TextSettingsRow>
  );

  const bioRow = (
    <TextSettingsRow
      label="Bio"
      description="A short summary shown at the top of your profile."
      characterLimit={256}
      rows={4}
      placeholder="What you work on…"
      editing={editing === "description"}
      saving={saving}
      draft={textDraft}
      error={rowError}
      onDraftChange={setTextDraft}
      onEdit={() => openEdit("description")}
      onCancel={cancelEdit}
      onSubmit={() => void submitProfilePatch({ description: textDraft }, "Bio saved.")}
    >
      {profile.description ? (
        <Text className="settings-multiline" dir="auto">
          {profile.description}
        </Text>
      ) : (
        <NotSet />
      )}
    </TextSettingsRow>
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
      disabled={saving}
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
      disabled={saving}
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
    <TextSettingsRow
      label="Website"
      description="Your main website or homepage."
      fieldLabel="Website URL"
      type="url"
      placeholder="https://example.org"
      editing={editing === "website"}
      saving={saving}
      draft={textDraft}
      error={rowError}
      onDraftChange={setTextDraft}
      onEdit={() => openEdit("website")}
      onCancel={cancelEdit}
      onSubmit={() => void submitProfilePatch({ website: textDraft }, "Website saved.")}
    >
      {safeWebsite ? (
        <a href={safeWebsite} target="_blank" rel="noopener noreferrer" className="break-anywhere">
          {profile.website}
        </a>
      ) : profile.website ? (
        <Text className="break-anywhere">{profile.website}</Text>
      ) : (
        <NotSet />
      )}
    </TextSettingsRow>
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
        {orgEditor.rows.legalName}
        {bioRow}
        {orgEditor.rows.description}
        {orgEditor.rows.organizationType}
        {orgEditor.rows.foundedDate}
        {orgEditor.rows.primaryLocation}
        {orgEditor.rows.additionalLocations}
        {orgEditor.rows.visibility}
      </SettingsGroup>

      <SettingsGroup title="Images">
        {photoRow}
        {orgEditor.rows.fullLogo}
        {bannerRow}
      </SettingsGroup>

      <SettingsGroup title="Contact & links">
        {websiteRow}
        {orgEditor.rows.links}
        {orgEditor.rows.publicEmail}
      </SettingsGroup>
    </>
  );
}
