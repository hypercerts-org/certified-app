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
import { ArrowRight, Location, Organization } from "@hypercerts-org/ui-react/icons";
import { useState } from "react";
import { toast } from "sonner";
import type { OrganizationPatch, saveOrganizationFields } from "@/actions/profile";
import { LocationMap } from "@/components/maps/location-map";
import { LocationField, LocationPicker } from "@/components/maps/location-picker";
import type { LocationChoice } from "@/lib/forms/location-choice";
import { toSafeUrl } from "@/lib/safe-url";
import type { SavedPlace } from "@/server/hypercerts/queries";
import type { OrganizationDetails } from "@/server/hypercerts/write/repo-reads";
import { EditableRow, NotSet } from "./editable-row";
import {
  getTypeLabel,
  LinkFields,
  OrganizationTypeFields,
  toLinks,
  toTypeFields,
  toTypes,
} from "./organization-fields";
import { ProfileMediaRow } from "./profile-media-row";
import { SettingsRow } from "./settings-frame";

const dateFormat = new Intl.DateTimeFormat("en", { dateStyle: "medium" });

function formatDateLabel(iso: string): string {
  const date = fromISODate(iso);
  return date ? dateFormat.format(date) : iso;
}

export type SaveOrganization = (
  patch: OrganizationPatch,
) => ReturnType<typeof saveOrganizationFields>;

type RowProps = { organization: OrganizationDetails; save: SaveOrganization };

/** Callout prompting personal accounts to add organization metadata or convert to a group. */
export function OrganizationCallout({ onAddDetails }: { onAddDetails: () => void }) {
  return (
    <Card variant="tint" className="flex flex-col gap-4">
      <div className="flex max-w-2xl flex-col gap-1">
        <Heading level={2} size="heading">
          Using this account for an organization?
        </Heading>
        <Text size="body-sm" tone="muted">
          Add organization details like legal name, location, logo, and links to this profile, or
          turn this account into an organization account that teammates can manage together.
        </Text>
      </div>
      <div className="flex flex-wrap items-center gap-2">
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

export function OrganizationTypeRow({ organization, save }: RowProps) {
  return (
    <EditableRow
      label="Organization type"
      description="How this organization is structured."
      values={{ types: toTypeFields(organization.organizationType) }}
      save={({ types }) => save({ organizationType: toTypes(types) })}
      fields={(form) => <OrganizationTypeFields form={form} fields="types" />}
    >
      {organization.organizationType.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {organization.organizationType.map((type) => (
            <Badge key={type} variant="neutral">
              {getTypeLabel(type)}
            </Badge>
          ))}
        </div>
      )}
    </EditableRow>
  );
}

export function FoundedDateRow({ organization, save }: RowProps) {
  return (
    <EditableRow
      label="Founded date"
      description="When the organization was founded."
      values={{ foundedDate: organization.foundedDate }}
      save={save}
      fields={(form) => (
        <form.AppField name="foundedDate">
          {(field) => <field.DateField label="Founded date" />}
        </form.AppField>
      )}
    >
      {organization.foundedDate && <Text>{formatDateLabel(organization.foundedDate)}</Text>}
    </EditableRow>
  );
}

export function LinksRow({ organization, save }: RowProps) {
  return (
    <EditableRow
      label="Links"
      description="Additional websites, social profiles, or donation pages."
      values={{ links: organization.urls }}
      save={({ links }) => save({ urls: toLinks(links) })}
      fields={(form) => <LinkFields form={form} fields={{ links: "links" }} max={20} />}
    >
      {organization.urls.length > 0 && (
        <ul className="flex flex-col gap-1">
          {organization.urls.map(({ url, label }) => {
            const href = toSafeUrl(url);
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

export function VisibilityRow({ organization, save }: RowProps) {
  return (
    <EditableRow
      label="Visibility"
      description="Whether this organization appears in public directories. Unlisted hides it from directories, but its profile and records remain publicly readable."
      values={{ visibility: organization.visibility }}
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
      <Text>{organization.visibility === "unlisted" ? "Unlisted" : "Public"}</Text>
    </EditableRow>
  );
}

/** Where the organization is based. `shown` is how its profile names the place. */
export function PrimaryLocationRow({
  organization,
  save,
  places,
  shown,
  avatarUrl,
}: RowProps & {
  places: SavedPlace[];
  shown: Pick<SavedPlace, "name" | "point"> | null;
  avatarUrl: string | null;
}) {
  const saved = places.find(({ uri }) => uri === organization.locationUri);
  const name = shown?.name ?? saved?.name ?? organization.locationUri;
  const point = shown?.point ?? saved?.point ?? null;
  const values: { location: LocationChoice | null } = {
    location: organization.locationUri
      ? {
          kind: "saved",
          uri: organization.locationUri,
          name: saved?.name ?? name ?? organization.locationUri,
          point: saved?.point ?? point,
        }
      : null,
  };
  return (
    <EditableRow
      label="Primary location"
      description="Where the organization is based."
      values={values}
      save={save}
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
        <div className="flex max-w-sm flex-col gap-3">
          <Text dir="auto">{name}</Text>
          {point && <LocationMap point={point} label={name} imageUrl={avatarUrl} />}
        </div>
      )}
    </EditableRow>
  );
}

/** The wide logo, beside the profile icon every account has. */
export function LogoRow({ organization, save }: RowProps) {
  return (
    <ProfileMediaRow
      cropPreset="logo"
      label="Full logo"
      description="Optional horizontal logo or wordmark (with your name included), used in partner listings and apps where your logo stands alone. Transparent PNG or WebP, up to 1200 px wide."
      ariaLabel="Upload full organization logo"
      hasImage={Boolean(organization.logoUrl)}
      updatedToast="Full logo updated."
      removedToast="Full logo removed."
      save={(logo) => save({ logo })}
    >
      {organization.logoUrl ? (
        /* biome-ignore lint/performance/noImgElement: AT Protocol blob CDN image */
        <img
          src={organization.logoUrl}
          alt=""
          className="max-h-14 max-w-56 self-start rounded-hc-control border border-line bg-tint px-3 py-2 object-contain"
        />
      ) : (
        <NotSet />
      )}
    </ProfileMediaRow>
  );
}

/** Not a form: a location is added as soon as it is picked, and removed at once. */
export function AdditionalLocationsRow({
  organization,
  save,
  places,
}: RowProps & { places: SavedPlace[] }) {
  const [picking, setPicking] = useState(false);
  // The location being removed, or "new" while one is added.
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const uris = organization.additionalLocationUris;

  const change = async (what: string, patch: OrganizationPatch, done: string) => {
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
        <Button
          variant="link"
          size="lg"
          disabled={saving !== null}
          onClick={() => setPicking(true)}
        >
          Add location
        </Button>
      }
    >
      {uris.length > 0 ? (
        <ul className="flex flex-col gap-2">
          {uris.map((uri) => {
            const label = places.find((place) => place.uri === uri)?.name ?? uri;
            return (
              <li key={uri} className="flex items-center justify-between gap-3">
                <span className="inline-flex min-w-0 items-center gap-2">
                  <Location size={15} aria-hidden className="shrink-0 text-muted" />
                  <Text as="span" size="body-sm" tone="ink" dir="auto">
                    {label}
                  </Text>
                </span>
                <Button
                  variant="link"
                  size="lg"
                  disabled={saving !== null}
                  aria-label={`Remove ${label}`}
                  onClick={() =>
                    void change(uri, { removeLocationUri: uri }, "Additional location removed.")
                  }
                >
                  {saving === uri ? "Removing…" : "Remove"}
                </Button>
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
          saved={places.filter(
            ({ uri }) => uri !== organization.locationUri && !uris.includes(uri),
          )}
          initial={null}
          onClose={() => setPicking(false)}
          onPick={(choice) => {
            setPicking(false);
            void change("new", { addLocation: choice }, "Additional location added.");
          }}
        />
      )}
    </SettingsRow>
  );
}
