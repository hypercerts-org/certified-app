"use client";

// Profile settings: the rows only organizations have, and the prompt to become
// one.

import {
  Badge,
  Button,
  Card,
  ErrorMessage,
  fromISODate,
  Heading,
  Text,
} from "@hypercerts-org/ui-react";
import { useState } from "react";
import { toast } from "sonner";
import type { saveOrganizationField } from "@/actions/profile";
import { ArrowRight, Location, Organization } from "@/components/icons";
import { LocationMap } from "@/components/maps/location-map";
import { LocationField, LocationPicker } from "@/components/maps/location-picker";
import type { LocationChoice } from "@/lib/forms/location-choice";
import { safeUrl } from "@/lib/safe-url";
import type { SavedPlace } from "@/server/hypercerts/queries";
import type { OrganizationDetails } from "@/server/hypercerts/write/repo-reads";
import { EditableRow, NotSet } from "./editable-row";
import {
  LinkFields,
  OrganizationTypeFields,
  toLinks,
  toTypeFields,
  toTypes,
  typeLabel,
} from "./organization-fields";
import { ProfileMediaRow } from "./profile-media-row";
import { SettingsAction, SettingsRow } from "./settings-frame";

const dateFormat = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeZone: "UTC" });

function dateLabel(iso: string): string {
  const date = fromISODate(iso);
  return date ? dateFormat.format(date) : iso;
}

export type SaveOrganization = (
  patch: Parameters<typeof saveOrganizationField>[0]["patch"],
) => ReturnType<typeof saveOrganizationField>;

type RowProps = { org: OrganizationDetails; save: SaveOrganization };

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

export function OrganizationTypeRow({ org, save }: RowProps) {
  return (
    <EditableRow
      label="Organization type"
      description="How this organization is structured."
      values={{ types: toTypeFields(org.organizationType) }}
      save={({ types }) => save({ organizationType: toTypes(types) })}
      fields={(form) => <OrganizationTypeFields form={form} fields="types" />}
    >
      {org.organizationType.length > 0 && (
        <div className="settings-tag-list">
          {org.organizationType.map((type) => (
            <Badge key={type} variant="neutral">
              {typeLabel(type)}
            </Badge>
          ))}
        </div>
      )}
    </EditableRow>
  );
}

export function FoundedDateRow({ org, save }: RowProps) {
  return (
    <EditableRow
      label="Founded date"
      description="When the organization was founded."
      values={{ foundedDate: org.foundedDate }}
      save={save}
      fields={(form) => (
        <form.AppField name="foundedDate">
          {(field) => <field.DateField label="Founded date" />}
        </form.AppField>
      )}
    >
      {org.foundedDate && <Text>{dateLabel(org.foundedDate)}</Text>}
    </EditableRow>
  );
}

export function LinksRow({ org, save }: RowProps) {
  return (
    <EditableRow
      label="Links"
      description="Additional websites, social profiles, or donation pages."
      values={{ links: org.urls }}
      save={({ links }) => save({ urls: toLinks(links) })}
      fields={(form) => <LinkFields form={form} fields={{ links: "links" }} max={20} />}
    >
      {org.urls.length > 0 && (
        <ul className="settings-url-list">
          {org.urls.map(({ url, label }) => {
            const href = safeUrl(url);
            const text = label ? `${label} (${url})` : url;
            return (
              <li key={`${url}-${label}`}>
                {href ? (
                  <a
                    href={href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="break-anywhere"
                  >
                    {text}
                  </a>
                ) : (
                  <Text className="break-anywhere">{text}</Text>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </EditableRow>
  );
}

export function VisibilityRow({ org, save }: RowProps) {
  return (
    <EditableRow
      label="Visibility"
      description="Whether this organization appears in public directories. Unlisted hides it from directories, but its profile and records remain publicly readable."
      values={{ visibility: org.visibility }}
      save={save}
      fields={(form) => (
        <form.AppField name="visibility">
          {(field) => (
            <field.ChoiceField
              label="Directory visibility"
              options={[
                { value: "public", label: "Public" },
                { value: "unlisted", label: "Unlisted" },
              ]}
            />
          )}
        </form.AppField>
      )}
    >
      <Text>{org.visibility === "unlisted" ? "Unlisted" : "Public"}</Text>
    </EditableRow>
  );
}

/** Where the organization is based. `shown` is how its profile names the place. */
export function PrimaryLocationRow({
  org,
  save,
  places,
  shown,
  avatarUrl,
}: RowProps & {
  places: SavedPlace[];
  shown: Pick<SavedPlace, "name" | "point"> | null;
  avatarUrl: string | null;
}) {
  const saved = places.find(({ uri }) => uri === org.locationUri);
  const name = shown?.name ?? saved?.name ?? org.locationUri;
  const point = shown?.point ?? saved?.point ?? null;
  const values: { location: LocationChoice | null } = {
    location: org.locationUri
      ? {
          kind: "saved",
          uri: org.locationUri,
          name: saved?.name ?? name ?? org.locationUri,
          point: saved?.point ?? point,
        }
      : null,
  };
  return (
    <EditableRow
      label="Primary location"
      description="Where the organization is based."
      values={values}
      save={({ location }) => save({ locationChoice: location })}
      fields={(form) => (
        <form.AppField name="location">
          {(field) => (
            <LocationField
              label="Primary location"
              value={field.state.value}
              onChange={field.handleChange}
              saved={places}
            />
          )}
        </form.AppField>
      )}
    >
      {name && (
        <div className="settings-location-preview">
          <Text dir="auto">{name}</Text>
          {point && <LocationMap point={point} label={name} imageUrl={avatarUrl} />}
        </div>
      )}
    </EditableRow>
  );
}

/** The wide logo, beside the profile icon every account has. */
export function LogoRow({
  repo,
  org,
  onChange,
}: {
  repo: string;
  org: OrganizationDetails;
  onChange: (org: OrganizationDetails) => void;
}) {
  return (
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
      onChange={({ cid, url }) =>
        onChange({ ...org, exists: url !== null || org.exists, cid, logoUrl: url })
      }
    >
      {org.logoUrl ? (
        /* biome-ignore lint/performance/noImgElement: AT Protocol blob CDN image */
        <img src={org.logoUrl} alt="" className="settings-logo-preview" />
      ) : (
        <NotSet />
      )}
    </ProfileMediaRow>
  );
}

/** Not a form: a location is added as soon as it is picked, and removed at once. */
export function AdditionalLocationsRow({ org, save, places }: RowProps & { places: SavedPlace[] }) {
  const [picking, setPicking] = useState(false);
  // The location being removed, or "new" while one is added.
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const uris = org.additionalLocationUris;

  const change = async (what: string, patch: Parameters<SaveOrganization>[0], done: string) => {
    setSaving(what);
    setError(null);
    const result = await save(patch).catch(() => ({
      ok: false as const,
      message: "Couldn't confirm whether your changes were saved. Reload to check.",
    }));
    setSaving(null);
    if (result.ok) toast.success(done);
    else setError(result.message);
  };

  return (
    <SettingsRow
      label="Additional locations"
      description="Further places where this organization operates, such as branches or field offices."
      actions={
        <SettingsAction disabled={saving !== null} onClick={() => setPicking(true)}>
          Add location
        </SettingsAction>
      }
    >
      {uris.length > 0 ? (
        <ul className="settings-additional-locations">
          {uris.map((uri) => {
            const label = places.find((place) => place.uri === uri)?.name ?? uri;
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
                  disabled={saving !== null}
                  aria-label={`Remove ${label}`}
                  onClick={() =>
                    void change(
                      uri,
                      { removeAdditionalLocationUri: uri },
                      "Additional location removed.",
                    )
                  }
                >
                  {saving === uri ? "Removing…" : "Remove"}
                </SettingsAction>
              </li>
            );
          })}
        </ul>
      ) : (
        <NotSet />
      )}
      {error && <ErrorMessage live>{error}</ErrorMessage>}
      {picking && (
        <LocationPicker
          saved={places.filter(({ uri }) => uri !== org.locationUri && !uris.includes(uri))}
          initial={null}
          onClose={() => setPicking(false)}
          onPick={(choice) => {
            setPicking(false);
            void change(
              "new",
              { addAdditionalLocationChoice: choice },
              "Additional location added.",
            );
          }}
        />
      )}
    </SettingsRow>
  );
}
