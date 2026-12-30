"use client";

// The fields that creating an organization and editing its profile share: its
// types and its links.

import { Button, Checkbox, Eyebrow, Text } from "@hypercerts-org/ui-react";
import { Plus, Trash } from "@hypercerts-org/ui-react/icons";
import { withFieldGroup } from "@/components/forms/use-action-form";
import { createTextRule } from "@/lib/forms/form-rules";
import {
  checkProfileField,
  MAX_ORGANIZATION_TYPES,
  profileLimits,
} from "@/lib/forms/profile-rules";
import { normalizeUrl } from "@/lib/safe-url";
import type { OrganizationUrlItem } from "@/server/hypercerts/write/repo-reads";

const TYPES = [
  { value: "nonprofit", label: "Nonprofit" },
  { value: "ngo", label: "NGO" },
  { value: "government", label: "Government" },
  { value: "social-enterprise", label: "Social enterprise" },
  { value: "cooperative", label: "Cooperative" },
  { value: "foundation", label: "Foundation" },
  { value: "research", label: "Research" },
  { value: "community", label: "Community" },
];

/** The common types ticked, and any others, separated by commas. */
type TypeFields = { common: string[]; others: string };

export const NO_TYPES: TypeFields = { common: [], others: "" };

export const toTypeFields = (types: string[]): TypeFields => {
  const isCommon = (type: string) => TYPES.some(({ value }) => value === type);
  return {
    common: types.filter(isCommon),
    others: types.filter((type) => !isCommon(type)).join(", "),
  };
};

/** The types as stored: ticked and typed, each once. */
export const toTypes = ({ common, others }: TypeFields) => [
  ...new Set([
    ...common,
    ...others
      .split(",")
      .map((type) => type.trim())
      .filter(Boolean),
  ]),
];

/** A type's name: ours for a common one, else made from how it is stored. */
export const getTypeLabel = (type: string) =>
  TYPES.find(({ value }) => value === type)?.label ??
  type.charAt(0).toUpperCase() + type.slice(1).replaceAll("-", " ");

export const OrganizationTypeFields = withFieldGroup({
  defaultValues: NO_TYPES,
  render: ({ group }) => (
    <>
      <group.Field name="common">
        {(field) => (
          <div className="grid grid-cols-2 gap-x-4 gap-y-2">
            {TYPES.map(({ value, label }) => (
              <Checkbox
                key={value}
                label={label}
                checked={field.state.value.includes(value)}
                onChange={(event) =>
                  field.handleChange(
                    event.currentTarget.checked
                      ? [...field.state.value, value]
                      : field.state.value.filter((type) => type !== value),
                  )
                }
              />
            ))}
          </div>
        )}
      </group.Field>
      <group.AppField
        name="others"
        validators={{
          onDynamic: () => {
            const types = toTypes(group.state.values);
            if (types.length > MAX_ORGANIZATION_TYPES)
              return `Choose at most ${MAX_ORGANIZATION_TYPES} types.`;
            return types.some((value) => checkProfileField.organizationType({ value }))
              ? `Use at most ${profileLimits.organizationType.maxGraphemes} characters for each type, and commas between them.`
              : undefined;
          },
        }}
      >
        {(field) => (
          <field.TextField
            label="Other types"
            description="Comma-separated custom types if none of the above fit."
            placeholder="e.g. dao, mutual-aid"
          />
        )}
      </group.AppField>
    </>
  ),
});

/** The links as stored: complete addresses, without the rows left empty. */
export const toLinks = (links: OrganizationUrlItem[]) =>
  links.flatMap(({ url, label }) => {
    const href = normalizeUrl(url.trim());
    return href ? [{ url: href, label: label.trim() }] : [];
  });

export const LinkFields = withFieldGroup({
  defaultValues: { links: [] as OrganizationUrlItem[] },
  props: { max: 10 },
  render: ({ group, max }) => (
    <group.Field name="links" mode="array">
      {(list) => (
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <Eyebrow>Additional links</Eyebrow>
            {list.state.value.length < max && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => list.pushValue({ label: "", url: "" })}
              >
                <Plus size={14} aria-hidden />
                Add link
              </Button>
            )}
          </div>
          {list.state.value.length === 0 && (
            <Text size="body-sm" tone="muted">
              Social profiles, donation pages, or other reference links.
            </Text>
          )}
          {list.state.value.map((_, index) => (
            // Rows have no identity of their own until filled in.
            // biome-ignore lint/suspicious/noArrayIndexKey: TanStack Form addresses array rows by index
            <div key={index} className="flex items-start gap-2">
              <div className="flex min-w-0 flex-1 flex-col gap-2">
                <group.AppField
                  name={`links[${index}].label`}
                  validators={{ onDynamic: createTextRule(checkProfileField.linkLabel) }}
                >
                  {(field) => (
                    <field.TextField
                      aria-label={`Link ${index + 1} label`}
                      placeholder="Label (e.g. Donation page)"
                    />
                  )}
                </group.AppField>
                <group.AppField
                  name={`links[${index}].url`}
                  validators={{
                    // An empty row is skipped, not wrong.
                    onDynamic: ({ value }) =>
                      normalizeUrl(value.trim()) ||
                      !(value + (group.state.values.links[index]?.label ?? "")).trim()
                        ? undefined
                        : "Enter a valid URL, such as https://example.org.",
                  }}
                >
                  {(field) => (
                    <field.TextField
                      type="url"
                      aria-label={`Link ${index + 1} URL`}
                      placeholder="https://example.org"
                    />
                  )}
                </group.AppField>
              </div>
              <Button
                variant="ghost"
                size="icon"
                aria-label={`Remove link ${index + 1}`}
                onClick={() => list.removeValue(index)}
              >
                <Trash size={15} aria-hidden />
              </Button>
            </div>
          ))}
        </div>
      )}
    </group.Field>
  ),
});
