"use client";

// Profile settings: the rows only organizations have, and the prompt to become
// one.

import {
  Badge,
  Button,
  Card,
  Checkbox,
  DatePicker,
  ErrorMessage,
  Field,
  fromISODate,
  Heading,
  Input,
  SegmentedControl,
  Text,
  toISODate,
} from "@hypercerts-org/ui-react";
import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { saveOrganizationField } from "@/actions/profile";
import { ArrowRight, Location, Organization, Plus, Trash, X } from "@/components/icons";
import { LocationMap } from "@/components/maps/location-map";
import { LocationField, LocationPicker } from "@/components/maps/location-picker";
import type { LocationChoice, Point } from "@/lib/forms/location-choice";
import { queryKeys } from "@/lib/query-keys";
import { isEmail } from "@/lib/records/validate";
import { normalizeUrl, safeUrl } from "@/lib/safe-url";
import type { SavedPlace } from "@/server/hypercerts/queries";
import type {
  OrganizationDetails,
  OrganizationUrlItem,
} from "@/server/hypercerts/write/repo-reads";
import { EditableSettingsRow, NotSet, ProfileMediaRow, TextSettingsRow } from "./profile-media-row";
import { SettingsAction, SettingsRow } from "./settings-frame";

const COMMON_ORG_TYPES = [
  { value: "nonprofit", label: "Nonprofit" },
  { value: "ngo", label: "NGO" },
  { value: "government", label: "Government" },
  { value: "social-enterprise", label: "Social enterprise" },
  { value: "cooperative", label: "Cooperative" },
  { value: "foundation", label: "Foundation" },
  { value: "research", label: "Research" },
  { value: "community", label: "Community" },
] as const;

const COMMON_ORG_TYPE_SET = new Set<string>(COMMON_ORG_TYPES.map((t) => t.value));

function formatOrgType(value: string): string {
  const known = COMMON_ORG_TYPES.find((t) => t.value === value);
  if (known) return known.label;
  return value.charAt(0).toUpperCase() + value.slice(1).replaceAll("-", " ");
}

function formatDateDisplay(iso: string): string {
  if (!iso) return "";
  const date = fromISODate(iso);
  if (!date) return iso;
  return new Intl.DateTimeFormat("en", {
    year: "numeric",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(date);
}

type OrgEditableRow =
  | "legalName"
  | "publicEmail"
  | "organizationType"
  | "foundedDate"
  | "location"
  | "urls"
  | "longDescription"
  | "visibility";

/** Callout prompting personal accounts to add organization metadata or convert to a group. */
export function OrganizationCallout({ onAddDetails }: { onAddDetails: () => void }) {
  return (
    <Card variant="tint" className="profile-org-callout">
      <div className="profile-org-callout-copy">
        <Heading level={2} size="heading">
          Using this account for an organization?
        </Heading>
        <Text size="body-sm" tone="muted">
          Add organization details like legal name, location, logo, and links to this profile, or
          turn this account into an organization account that teammates can manage together.
        </Text>
      </div>
      <div className="profile-org-callout-actions">
        <Button variant="secondary" size="sm" onClick={onAddDetails}>
          <Organization size={15} aria-hidden />
          Add organization details
        </Button>
        <Button href="/settings" variant="ghost" size="sm">
          Turn into an organization account
          <ArrowRight size={14} aria-hidden />
        </Button>
      </div>
    </Card>
  );
}

/** Manages editing state and rows for `app.certified.actor.organization/self`. */
export function useOrganizationRows({
  repo,
  organization: org,
  onOrganizationChange,
  savedLocations,
  initialLocationName,
  initialLocationPoint,
  avatarUrl,
  onOpenEdit,
}: {
  repo: string;
  organization: OrganizationDetails;
  onOrganizationChange: (next: OrganizationDetails) => void;
  savedLocations: SavedPlace[];
  initialLocationName: string | null;
  initialLocationPoint: Point | null;
  avatarUrl: string | null;
  onOpenEdit?: () => void;
}) {
  const queryClient = useQueryClient();
  const [locationName, setLocationName] = useState<string | null>(() => {
    if (initialLocationName) return initialLocationName;
    if (!org.locationUri) return null;
    return savedLocations.find((p) => p.uri === org.locationUri)?.name ?? null;
  });
  const [locationPoint, setLocationPoint] = useState<Point | null>(() => {
    if (initialLocationPoint) return initialLocationPoint;
    if (!org.locationUri) return null;
    return savedLocations.find((p) => p.uri === org.locationUri)?.point ?? null;
  });

  const [editing, setEditing] = useState<OrgEditableRow | null>(null);
  const [saving, setSaving] = useState(false);
  const [rowError, setRowError] = useState<string | null>(null);

  const [textDraft, setTextDraft] = useState("");
  const [selectedOrgTypes, setSelectedOrgTypes] = useState<string[]>([]);
  const [customOrgTypes, setCustomOrgTypes] = useState("");
  const [dateDraft, setDateDraft] = useState("");
  const [locationDraft, setLocationDraft] = useState<LocationChoice | null>(null);
  const [urlsDraft, setUrlsDraft] = useState<Array<OrganizationUrlItem & { key: number }>>([]);
  const [visibilityDraft, setVisibilityDraft] = useState<"public" | "unlisted">("public");
  const [addingAdditionalLocation, setAddingAdditionalLocation] = useState(false);
  const [additionalLocationError, setAdditionalLocationError] = useState<string | null>(null);
  const [removingLocationUri, setRemovingLocationUri] = useState<string | null>(null);
  const [knownLocations, setKnownLocations] = useState<SavedPlace[]>(savedLocations);
  const nextUrlKey = useRef(1);

  const cancelEdit = () => {
    setEditing(null);
    setRowError(null);
  };

  const openEdit = (row: OrgEditableRow) => {
    onOpenEdit?.();
    setRowError(null);
    setEditing(row);
    switch (row) {
      case "legalName":
        setTextDraft(org.legalName);
        break;
      case "publicEmail":
        setTextDraft(org.publicEmail);
        break;
      case "organizationType":
        setSelectedOrgTypes(org.organizationType.filter((t) => COMMON_ORG_TYPE_SET.has(t)));
        setCustomOrgTypes(
          org.organizationType.filter((t) => !COMMON_ORG_TYPE_SET.has(t)).join(", "),
        );
        break;
      case "foundedDate":
        setDateDraft(org.foundedDate);
        break;
      case "location": {
        if (!org.locationUri) {
          setLocationDraft(null);
        } else {
          const match = knownLocations.find((p) => p.uri === org.locationUri);
          setLocationDraft({
            kind: "saved",
            uri: org.locationUri,
            name: match?.name ?? locationName ?? org.locationUri,
            point: match?.point ?? locationPoint ?? null,
          });
        }
        break;
      }
      case "urls":
        setUrlsDraft(
          org.urls.length > 0
            ? org.urls.map((item) => ({ ...item, key: nextUrlKey.current++ }))
            : [{ url: "", label: "", key: nextUrlKey.current++ }],
        );
        break;
      case "longDescription":
        setTextDraft(org.longDescription);
        break;
      case "visibility":
        setVisibilityDraft(org.visibility);
        break;
    }
  };

  const submitOrgPatch = async (
    patch: Parameters<typeof saveOrganizationField>[0]["patch"],
    successMessage: string,
    nextLocationName?: string | null,
    nextLocationPoint?: Point | null,
  ) => {
    setSaving(true);
    setRowError(null);
    try {
      const result = await saveOrganizationField({
        repo,
        expectedCid: org.cid,
        patch,
      });
      if (!result.ok) {
        setRowError(result.message);
        return;
      }
      onOrganizationChange(result.data);
      if (nextLocationName !== undefined) setLocationName(nextLocationName);
      if (nextLocationPoint !== undefined) setLocationPoint(nextLocationPoint);
      if (result.data.locationUri && nextLocationName) {
        const uri = result.data.locationUri;
        setKnownLocations((prev) =>
          prev.some((p) => p.uri === uri)
            ? prev
            : [...prev, { uri, name: nextLocationName, point: nextLocationPoint ?? null }],
        );
      }
      setEditing(null);
      toast.success(successMessage);
      void queryClient.invalidateQueries({ queryKey: queryKeys.myOrganizations });
    } catch {
      setRowError("Couldn't confirm whether your changes were saved. Reload to check.");
    } finally {
      setSaving(false);
    }
  };

  const addAdditionalLocation = async (choice: LocationChoice) => {
    setAddingAdditionalLocation(false);
    setSaving(true);
    setAdditionalLocationError(null);
    const prevUris = new Set(org.additionalLocationUris);
    try {
      const result = await saveOrganizationField({
        repo,
        expectedCid: org.cid,
        patch: { addAdditionalLocationChoice: choice },
      });
      if (!result.ok) {
        setAdditionalLocationError(result.message);
        return;
      }
      onOrganizationChange(result.data);
      const addedUri =
        choice.kind === "saved"
          ? choice.uri
          : result.data.additionalLocationUris.find((uri) => !prevUris.has(uri));
      if (addedUri) {
        setKnownLocations((prev) =>
          prev.some((p) => p.uri === addedUri)
            ? prev
            : [...prev, { uri: addedUri, name: choice.name, point: choice.point }],
        );
      }
      toast.success("Additional location added.");
      void queryClient.invalidateQueries({ queryKey: queryKeys.myOrganizations });
    } catch {
      setAdditionalLocationError(
        "Couldn't confirm whether the location was added. Reload to check.",
      );
    } finally {
      setSaving(false);
    }
  };

  const removeAdditionalLocation = async (uri: string) => {
    setSaving(true);
    setRemovingLocationUri(uri);
    setAdditionalLocationError(null);
    try {
      const result = await saveOrganizationField({
        repo,
        expectedCid: org.cid,
        patch: { removeAdditionalLocationUri: uri },
      });
      if (!result.ok) {
        setAdditionalLocationError(result.message);
        return;
      }
      onOrganizationChange(result.data);
      toast.success("Additional location removed.");
      void queryClient.invalidateQueries({ queryKey: queryKeys.myOrganizations });
    } catch {
      setAdditionalLocationError(
        "Couldn't confirm whether the location was removed. Reload to check.",
      );
    } finally {
      setSaving(false);
      setRemovingLocationUri(null);
    }
  };

  const resolvedLocationLabel =
    org.locationUri &&
    (locationName ??
      knownLocations.find((p) => p.uri === org.locationUri)?.name ??
      org.locationUri);
  const resolvedLocationPoint = org.locationUri
    ? (locationPoint ?? knownLocations.find((p) => p.uri === org.locationUri)?.point ?? null)
    : null;
  const pickableAdditionalSaved = knownLocations.filter(
    (p) => p.uri !== org.locationUri && !org.additionalLocationUris.includes(p.uri),
  );

  const legalName = (
    <TextSettingsRow
      label="Legal name"
      description="Registered or formal organization name."
      characterLimit={256}
      placeholder="Registered entity name"
      editing={editing === "legalName"}
      saving={saving}
      draft={textDraft}
      error={rowError}
      onDraftChange={setTextDraft}
      onEdit={() => openEdit("legalName")}
      onCancel={cancelEdit}
      onSubmit={() => void submitOrgPatch({ legalName: textDraft }, "Legal name saved.")}
    >
      {org.legalName ? <Text dir="auto">{org.legalName}</Text> : <NotSet />}
    </TextSettingsRow>
  );

  const organizationType = (
    <EditableSettingsRow
      label="Organization type"
      description="How this organization is structured."
      editing={editing === "organizationType"}
      saving={saving}
      onEdit={() => openEdit("organizationType")}
      onCancel={cancelEdit}
      onSubmit={() => {
        const custom = customOrgTypes
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean);
        const combined = [...new Set([...selectedOrgTypes, ...custom])];
        void submitOrgPatch({ organizationType: combined }, "Organization type saved.");
      }}
      editor={
        <>
          <div className="settings-checkbox-grid">
            {COMMON_ORG_TYPES.map((type) => (
              <Checkbox
                key={type.value}
                label={type.label}
                checked={selectedOrgTypes.includes(type.value)}
                onChange={(e) => {
                  const checked = e.currentTarget.checked;
                  setSelectedOrgTypes((prev) =>
                    checked ? [...prev, type.value] : prev.filter((item) => item !== type.value),
                  );
                }}
              />
            ))}
          </div>
          <Field
            label="Other types"
            description="Optional comma-separated custom types."
            error={rowError ?? undefined}
          >
            {(field) => (
              <Input
                {...field}
                value={customOrgTypes}
                onChange={(e) => setCustomOrgTypes(e.currentTarget.value)}
                placeholder="e.g. dao, mutual-aid"
              />
            )}
          </Field>
        </>
      }
    >
      {org.organizationType.length > 0 ? (
        <div className="settings-tag-list">
          {org.organizationType.map((type) => (
            <Badge key={type} variant="neutral">
              {formatOrgType(type)}
            </Badge>
          ))}
        </div>
      ) : (
        <NotSet />
      )}
    </EditableSettingsRow>
  );

  const foundedDate = (
    <EditableSettingsRow
      label="Founded date"
      description="When the organization was founded."
      editing={editing === "foundedDate"}
      saving={saving}
      onEdit={() => openEdit("foundedDate")}
      onCancel={cancelEdit}
      onSubmit={() => void submitOrgPatch({ foundedDate: dateDraft }, "Founded date saved.")}
      editor={
        <Field label="Founded date" error={rowError ?? undefined}>
          {(wiring) => (
            <div className="date-field">
              <DatePicker
                id={wiring.id}
                aria-describedby={wiring["aria-describedby"]}
                invalid={wiring.invalid}
                label="Founded date"
                value={fromISODate(dateDraft)}
                onChange={(date) => setDateDraft(toISODate(date))}
              />
              {dateDraft && (
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Clear founded date"
                  onClick={() => setDateDraft("")}
                >
                  <X size={16} aria-hidden />
                </Button>
              )}
            </div>
          )}
        </Field>
      }
    >
      {org.foundedDate ? <Text>{formatDateDisplay(org.foundedDate)}</Text> : <NotSet />}
    </EditableSettingsRow>
  );

  const description = (
    <TextSettingsRow
      label="Description"
      description="Extended description shown on your profile."
      rows={6}
      placeholder="Describe your organization's mission and work…"
      editing={editing === "longDescription"}
      saving={saving}
      readOnly={org.longDescriptionReadOnly}
      draft={textDraft}
      error={rowError}
      onDraftChange={setTextDraft}
      onEdit={() => openEdit("longDescription")}
      onCancel={cancelEdit}
      onSubmit={() => void submitOrgPatch({ longDescription: textDraft }, "Description saved.")}
    >
      {org.longDescriptionReadOnly ? (
        <Text size="body-sm" tone="muted">
          Managed as a formatted document in another app; editing here is disabled to preserve its
          formatting.
        </Text>
      ) : org.longDescription ? (
        <Text className="settings-multiline" dir="auto">
          {org.longDescription}
        </Text>
      ) : (
        <NotSet />
      )}
    </TextSettingsRow>
  );

  const primaryLocation = (
    <EditableSettingsRow
      label="Primary location"
      description="Where the organization is based."
      editing={editing === "location"}
      saving={saving}
      onEdit={() => openEdit("location")}
      onCancel={cancelEdit}
      onSubmit={() =>
        void submitOrgPatch(
          { locationChoice: locationDraft },
          locationDraft ? "Primary location saved." : "Primary location removed.",
          locationDraft ? locationDraft.name : null,
          locationDraft ? locationDraft.point : null,
        )
      }
      editor={
        <LocationField
          label="Primary location"
          value={locationDraft}
          onChange={setLocationDraft}
          saved={knownLocations}
          error={rowError ?? undefined}
        />
      }
    >
      {resolvedLocationLabel ? (
        <div className="settings-location-preview">
          <Text dir="auto">{resolvedLocationLabel}</Text>
          {resolvedLocationPoint && (
            <LocationMap
              point={resolvedLocationPoint}
              label={resolvedLocationLabel}
              imageUrl={avatarUrl}
            />
          )}
        </div>
      ) : (
        <NotSet />
      )}
    </EditableSettingsRow>
  );

  const additionalLocations = (
    <SettingsRow
      label="Additional locations"
      description="Further places where this organization operates, such as branches or field offices."
      actions={
        <SettingsAction
          onClick={() => {
            setAdditionalLocationError(null);
            setAddingAdditionalLocation(true);
          }}
          disabled={saving}
        >
          Add location
        </SettingsAction>
      }
    >
      {org.additionalLocationUris.length > 0 ? (
        <ul className="settings-additional-locations">
          {org.additionalLocationUris.map((uri) => {
            const match = knownLocations.find((p) => p.uri === uri);
            const label = match?.name ?? uri;
            const removing = removingLocationUri === uri;
            return (
              <li key={uri} className="settings-additional-location-item">
                <span className="settings-additional-location-name">
                  <Location size={15} aria-hidden />
                  <Text as="span" size="body-sm" dir="auto">
                    {label}
                  </Text>
                </span>
                <SettingsAction
                  tone="muted"
                  disabled={saving}
                  aria-label={`Remove ${label}`}
                  onClick={() => void removeAdditionalLocation(uri)}
                >
                  {removing ? "Removing…" : "Remove"}
                </SettingsAction>
              </li>
            );
          })}
        </ul>
      ) : (
        <NotSet />
      )}
      {additionalLocationError && <ErrorMessage live>{additionalLocationError}</ErrorMessage>}
      {addingAdditionalLocation && (
        <LocationPicker
          saved={pickableAdditionalSaved}
          initial={null}
          onClose={() => setAddingAdditionalLocation(false)}
          onPick={(choice) => void addAdditionalLocation(choice)}
        />
      )}
    </SettingsRow>
  );

  const fullLogo = (
    <ProfileMediaRow
      repo={repo}
      slot="logo"
      expectedCid={org.cid}
      label="Full logo"
      description="Optional horizontal logo or wordmark (with your name included), used in partner listings and apps where your logo stands alone. Transparent PNG or WebP, up to 1200 px wide."
      ariaLabel="Upload full organization logo"
      hasImage={Boolean(org.logoUrl)}
      disabled={saving}
      updatedToast="Full logo updated."
      removedToast="Full logo removed."
      onChange={({ cid, url }) => {
        onOrganizationChange({
          ...org,
          exists: url !== null ? true : org.exists,
          cid,
          logoUrl: url,
        });
      }}
    >
      {org.logoUrl ? (
        /* biome-ignore lint/performance/noImgElement: AT Protocol blob CDN image */
        <img src={org.logoUrl} alt="" className="settings-logo-preview" />
      ) : (
        <NotSet />
      )}
    </ProfileMediaRow>
  );

  const publicEmail = (
    <TextSettingsRow
      label="Public email"
      description="Shown publicly on your profile for inquiries."
      fieldLabel="Public contact email"
      fieldDescription="Visible to everyone, separate from your private sign-in email."
      type="email"
      placeholder="hello@example.org"
      editing={editing === "publicEmail"}
      saving={saving}
      draft={textDraft}
      error={rowError}
      onDraftChange={setTextDraft}
      onEdit={() => openEdit("publicEmail")}
      onCancel={cancelEdit}
      onSubmit={() => void submitOrgPatch({ publicEmail: textDraft }, "Public email saved.")}
    >
      {org.publicEmail ? (
        isEmail(org.publicEmail) ? (
          <a href={`mailto:${org.publicEmail}`} className="break-anywhere">
            {org.publicEmail}
          </a>
        ) : (
          <Text className="break-anywhere">{org.publicEmail}</Text>
        )
      ) : (
        <NotSet />
      )}
    </TextSettingsRow>
  );

  const links = (
    <EditableSettingsRow
      label="Links"
      description="Additional websites, social profiles, or donation pages."
      editing={editing === "urls"}
      saving={saving}
      onEdit={() => openEdit("urls")}
      onCancel={cancelEdit}
      onSubmit={() => {
        const cleaned = urlsDraft
          .map(({ url, label }) => ({ url: url.trim(), label: label.trim() }))
          .filter((item) => item.url.length > 0);
        void submitOrgPatch({ urls: cleaned }, "Links saved.");
      }}
      editor={
        <>
          {urlsDraft.map((item, idx) => (
            <div key={item.key} className="settings-url-editor-row">
              <Field label={idx === 0 ? "Label" : undefined}>
                {(field) => (
                  <Input
                    {...field}
                    aria-label={`Link ${idx + 1} label`}
                    value={item.label}
                    onChange={(e) => {
                      const val = e.currentTarget.value;
                      setUrlsDraft((prev) =>
                        prev.map((row) => (row.key === item.key ? { ...row, label: val } : row)),
                      );
                    }}
                    placeholder="Donation page"
                  />
                )}
              </Field>
              <Field label={idx === 0 ? "URL" : undefined}>
                {(field) => (
                  <Input
                    {...field}
                    type="url"
                    aria-label={`Link ${idx + 1} URL`}
                    value={item.url}
                    onChange={(e) => {
                      const val = e.currentTarget.value;
                      setUrlsDraft((prev) =>
                        prev.map((row) => (row.key === item.key ? { ...row, url: val } : row)),
                      );
                    }}
                    onBlur={() => {
                      const normalized = normalizeUrl(item.url);
                      if (normalized) {
                        setUrlsDraft((prev) =>
                          prev.map((row) =>
                            row.key === item.key ? { ...row, url: normalized } : row,
                          ),
                        );
                      }
                    }}
                    placeholder="https://example.org"
                  />
                )}
              </Field>
              <Button
                variant="ghost"
                size="icon"
                aria-label={`Remove link ${idx + 1}`}
                onClick={() => setUrlsDraft((prev) => prev.filter((row) => row.key !== item.key))}
              >
                <Trash size={16} aria-hidden />
              </Button>
            </div>
          ))}
          <div>
            <Button
              variant="secondary"
              size="sm"
              onClick={() =>
                setUrlsDraft((prev) => [...prev, { url: "", label: "", key: nextUrlKey.current++ }])
              }
            >
              <Plus size={14} aria-hidden />
              Add link
            </Button>
          </div>
          {rowError && <ErrorMessage live>{rowError}</ErrorMessage>}
        </>
      }
    >
      {org.urls.length > 0 ? (
        <ul className="settings-url-list">
          {org.urls.map((item) => {
            const safe = safeUrl(item.url);
            return (
              <li key={`${item.url}-${item.label}`}>
                {safe ? (
                  <a
                    href={safe}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="break-anywhere"
                  >
                    {item.label ? `${item.label} (${item.url})` : item.url}
                  </a>
                ) : (
                  <Text className="break-anywhere">
                    {item.label ? `${item.label} (${item.url})` : item.url}
                  </Text>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <NotSet />
      )}
    </EditableSettingsRow>
  );

  const visibility = (
    <EditableSettingsRow
      label="Visibility"
      description="Whether this organization appears in public directories. Unlisted hides it from directories, but its profile and records remain publicly readable."
      editing={editing === "visibility"}
      saving={saving}
      onEdit={() => openEdit("visibility")}
      onCancel={cancelEdit}
      onSubmit={() => void submitOrgPatch({ visibility: visibilityDraft }, "Visibility saved.")}
      editor={
        <>
          <SegmentedControl
            label="Directory visibility"
            value={visibilityDraft}
            onChange={(next) => setVisibilityDraft(next as "public" | "unlisted")}
            options={[
              { value: "public", label: "Public" },
              { value: "unlisted", label: "Unlisted" },
            ]}
          />
          {rowError && <ErrorMessage live>{rowError}</ErrorMessage>}
        </>
      }
    >
      <Text>{org.visibility === "unlisted" ? "Unlisted" : "Public"}</Text>
    </EditableSettingsRow>
  );

  return {
    cancelEdit,
    rows: {
      legalName,
      organizationType,
      foundedDate,
      description,
      primaryLocation,
      additionalLocations,
      fullLogo,
      publicEmail,
      links,
      visibility,
    },
  };
}
