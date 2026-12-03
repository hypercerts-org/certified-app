"use client";

import { Avatar, Text } from "@hypercerts-org/ui-react";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { avatarOf } from "@/components/actor";
import { saveProfileField } from "@/lib/hypercerts/profile-actions";
import type { SavedPlace } from "@/lib/hypercerts/queries";
import type { OrganizationDetails, ProfileDetails } from "@/lib/hypercerts/repo-reads";
import { queryKeys } from "@/lib/query-keys";
import { safeUrl } from "@/lib/safe-url";
import { OrganizationProfileSection } from "./organization-profile-section";
import {
  LanguagesSettingsRow,
  NotSet,
  ProfileMediaRow,
  TextSettingsRow,
} from "./profile-media-row";
import { SettingsGroup } from "./settings-frame";

type ProfileEditableRow = "displayName" | "pronouns" | "description" | "website" | "langs";

export function ProfileSettings({
  repo,
  handle,
  isGroup,
  initialProfile,
  initialOrganization,
  savedLocations,
  initialLocationName,
}: {
  repo: string;
  handle: string | null;
  isGroup: boolean;
  initialProfile: ProfileDetails;
  initialOrganization: OrganizationDetails;
  savedLocations: SavedPlace[];
  initialLocationName: string | null;
}) {
  const queryClient = useQueryClient();
  const [profile, setProfile] = useState(initialProfile);
  const [orgExists, setOrgExists] = useState(initialOrganization.exists);
  const [editing, setEditing] = useState<ProfileEditableRow | null>(null);
  const [saving, setSaving] = useState(false);
  const [rowError, setRowError] = useState<string | null>(null);
  const [textDraft, setTextDraft] = useState("");

  const isOrgShape = isGroup || orgExists;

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
      case "pronouns":
        setTextDraft(profile.pronouns);
        break;
      case "description":
        setTextDraft(profile.description);
        break;
      case "website":
        setTextDraft(profile.website);
        break;
      case "langs":
        setTextDraft(profile.langs.join(", "));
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

  return (
    <>
      <SettingsGroup
        title="Details"
        description="Shown on your public Certified profile and saved to your repository."
      >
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
          onSubmit={() =>
            void submitProfilePatch({ displayName: textDraft }, "Display name saved.")
          }
        >
          {profile.displayName ? <Text dir="auto">{profile.displayName}</Text> : <NotSet />}
        </TextSettingsRow>

        <TextSettingsRow
          label="Pronouns"
          description="Optional pronouns shown on your profile."
          maxLength={200}
          placeholder="she/her, they/them…"
          editing={editing === "pronouns"}
          saving={saving}
          draft={textDraft}
          error={rowError}
          onDraftChange={setTextDraft}
          onEdit={() => openEdit("pronouns")}
          onCancel={cancelEdit}
          onSubmit={() => void submitProfilePatch({ pronouns: textDraft }, "Pronouns saved.")}
        >
          {profile.pronouns ? <Text dir="auto">{profile.pronouns}</Text> : <NotSet />}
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

        <LanguagesSettingsRow
          label="Languages"
          description="Up to 3 language codes (BCP-47, for example en, es, pt-BR)."
          langs={profile.langs}
          editing={editing === "langs"}
          saving={saving}
          draft={textDraft}
          error={rowError}
          onDraftChange={setTextDraft}
          onEdit={() => openEdit("langs")}
          onCancel={cancelEdit}
          onError={setRowError}
          onSave={(tags) => void submitProfilePatch({ langs: tags }, "Languages saved.")}
        />
      </SettingsGroup>

      <OrganizationProfileSection
        repo={repo}
        isGroup={isGroup}
        initialOrganization={initialOrganization}
        savedLocations={savedLocations}
        initialLocationName={initialLocationName}
        onOrganizationCreated={() => setOrgExists(true)}
      />
    </>
  );
}
