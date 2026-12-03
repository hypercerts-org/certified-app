"use client";

import { Avatar, Text } from "@hypercerts-org/ui-react";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { avatarOf } from "@/components/actor";
import { saveProfileField } from "@/lib/hypercerts/profile-actions";
import type { SavedPlace } from "@/lib/hypercerts/queries";
import type { OrganizationDetails, ProfileDetails } from "@/lib/hypercerts/writes";
import type { Point } from "@/lib/location-choice";
import { queryKeys } from "@/lib/query-keys";
import { safeUrl } from "@/lib/safe-url";
import { OrganizationProfileSection } from "./organization-profile-section";
import { NotSet, ProfileMediaRow, TextSettingsRow } from "./profile-media-row";
import { SettingsGroup } from "./settings-frame";

type ProfileEditableRow = "displayName" | "description" | "website";
type ProfileEditorTab = "basic" | "organization";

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
  const [orgExists, setOrgExists] = useState(initialOrganization.exists);
  const [activeTab, setActiveTab] = useState<ProfileEditorTab>("basic");
  const [editing, setEditing] = useState<ProfileEditableRow | null>(null);
  const [saving, setSaving] = useState(false);
  const [rowError, setRowError] = useState<string | null>(null);
  const [textDraft, setTextDraft] = useState("");

  const isOrgShape = isGroup || orgExists;

  const selectTab = (tab: ProfileEditorTab) => {
    setActiveTab(tab);
    setEditing(null);
    setRowError(null);
  };

  const cancelEdit = () => {
    setEditing(null);
    setRowError(null);
  };

  const openEdit = (row: ProfileEditableRow) => {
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

  const basicSection = (
    <SettingsGroup>
      <TextSettingsRow
        label="Display name"
        description="How your name appears across Certified."
        maxLength={640}
        placeholder="Your name"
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

      <TextSettingsRow
        label="Bio"
        description="A short summary shown at the top of your profile."
        fieldDescription="Up to 256 characters."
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

      <ProfileMediaRow
        repo={repo}
        slot="avatar"
        expectedCid={profile.cid}
        label="Photo"
        description="Shown on your profile and next to your records. JPEG, PNG, or WebP up to 5 MB."
        ariaLabel="Upload profile photo"
        hasImage={Boolean(profile.avatarUrl)}
        disabled={saving}
        updatedToast="Photo updated."
        removedToast="Photo removed."
        onChange={({ cid, url }) => setProfile((prev) => ({ ...prev, cid, avatarUrl: url }))}
      >
        {profile.avatarUrl ? (
          /* biome-ignore lint/performance/noImgElement: AT Protocol blob CDN image */
          <img
            src={profile.avatarUrl}
            alt=""
            className="settings-avatar-preview"
            data-organization={isOrgShape ? "" : undefined}
          />
        ) : (
          <Avatar
            {...avatarOf({
              did: repo,
              handle,
              displayName: profile.displayName,
              avatarUrl: null,
              isOrganization: isOrgShape,
            })}
            size="lg"
          />
        )}
      </ProfileMediaRow>

      <ProfileMediaRow
        repo={repo}
        slot="banner"
        expectedCid={profile.cid}
        label="Banner"
        description="Wide cover image at the top of your profile. Up to 10 MB."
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
          <NotSet label="No banner" />
        )}
      </ProfileMediaRow>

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
          <a
            href={safeWebsite}
            target="_blank"
            rel="noopener noreferrer"
            className="break-anywhere"
          >
            {profile.website}
          </a>
        ) : profile.website ? (
          <Text className="break-anywhere">{profile.website}</Text>
        ) : (
          <NotSet />
        )}
      </TextSettingsRow>
    </SettingsGroup>
  );

  if (!isOrgShape) {
    return (
      <>
        {basicSection}
        <OrganizationProfileSection
          repo={repo}
          isGroup={isGroup}
          initialOrganization={initialOrganization}
          savedLocations={savedLocations}
          initialLocationName={initialLocationName}
          initialLocationPoint={initialLocationPoint}
          avatarUrl={profile.avatarUrl}
          onOrganizationCreated={() => {
            setOrgExists(true);
            setActiveTab("organization");
          }}
        />
      </>
    );
  }

  return (
    <>
      <div className="profile-tabs" role="tablist" aria-label="Profile sections">
        <button
          type="button"
          role="tab"
          id="profile-tab-basic"
          aria-selected={activeTab === "basic"}
          aria-controls="profile-panel-basic"
          className="profile-tab"
          onClick={() => selectTab("basic")}
        >
          Basic details
        </button>
        <button
          type="button"
          role="tab"
          id="profile-tab-organization"
          aria-selected={activeTab === "organization"}
          aria-controls="profile-panel-organization"
          className="profile-tab"
          onClick={() => selectTab("organization")}
        >
          Organization details
        </button>
      </div>

      {activeTab === "basic" ? (
        <div role="tabpanel" id="profile-panel-basic" aria-labelledby="profile-tab-basic">
          {basicSection}
        </div>
      ) : (
        <div
          role="tabpanel"
          id="profile-panel-organization"
          aria-labelledby="profile-tab-organization"
        >
          <OrganizationProfileSection
            repo={repo}
            isGroup={isGroup}
            initialOrganization={initialOrganization}
            savedLocations={savedLocations}
            initialLocationName={initialLocationName}
            initialLocationPoint={initialLocationPoint}
            avatarUrl={profile.avatarUrl}
            hideHeading={isGroup}
            onOrganizationCreated={() => setOrgExists(true)}
          />
        </div>
      )}
    </>
  );
}
