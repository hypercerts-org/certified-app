"use client";

// The form that creates a badge definition (`app.certified.badge.definition`)
// in `repo`, on the shared record form (record-form): fields on the left, a
// live preview and the icon on the right, then Cancel and Create. The rules are
// in lib/forms/badge-rules.

import { Checkbox, Field, SegmentedControl, Select } from "@hypercerts-org/ui-react";
import { Badge } from "@hypercerts-org/ui-react/icons";
import { createBadge } from "@/actions/badge";
import {
  AccountsField,
  type PickedAccount,
  splitEntries,
} from "@/components/badges/accounts-field";
import { useRecordForm } from "@/components/records/record-form";
import { useObjectUrl } from "@/hooks/use-object-url";
import {
  badgeFieldLimits,
  checkBadgeField,
  iconLimits,
  MAX_ALLOWED_ISSUERS,
} from "@/lib/forms/badge-rules";
import { createRequiredRule, createTextRule } from "@/lib/forms/form-rules";
import type { ImageChoice } from "@/lib/forms/image-choice";
import { getImageProblem } from "@/lib/forms/image-choice";
import { getWorkspaceHref } from "@/lib/navigation/routes";
import type { Did } from "@/lib/records/identifiers";

const BADGE_TYPES = [
  { value: "certification", label: "Certification" },
  { value: "verification", label: "Verification" },
  { value: "recognition", label: "Recognition" },
  { value: "participation", label: "Participation" },
  { value: "affiliation", label: "Affiliation" },
  { value: "endorsement", label: "Endorsement" },
  { value: "custom", label: "Other…" },
] as const;

type IssuerPolicy = "self" | "specific" | "anyone";

const POLICY_HINTS: Record<IssuerPolicy, string> = {
  self: "Only this account can hand out this badge.",
  specific: "Only the accounts listed below can hand out this badge.",
  anyone: "Any account on Certified can hand out this badge.",
};

type BadgeDraft = {
  title: string;
  preset: string;
  customType: string;
  description: string;
  issuerPolicy: IssuerPolicy;
  includeSelf: boolean;
  issuers: PickedAccount[];
  /** In the issuer input, not added yet: sent along on Create. */
  typedIssuer: string;
  icon: ImageChoice;
};

const EMPTY: BadgeDraft = {
  title: "",
  preset: "certification",
  customType: "",
  description: "",
  issuerPolicy: "self",
  includeSelf: true,
  issuers: [],
  typedIssuer: "",
  icon: null,
};

const LABELS: Record<string, string> = {
  title: "Title",
  customType: "Custom type",
  description: "Description",
  issuers: "Allowed accounts",
  icon: "Icon",
};

/** The badge type as stored: the chosen one, or the one typed for Other. */
const getBadgeType = (draft: BadgeDraft) =>
  draft.preset === "custom" ? draft.customType.trim() : draft.preset;

export function BadgeForm({ repo, cancelHref }: { repo: Did; cancelHref: string }) {
  const form = useRecordForm({
    defaultValues: EMPTY,
    publish: async (draft) => {
      const issuers = [
        ...(draft.includeSelf ? [repo] : []),
        ...draft.issuers.map((item) => item.value),
        ...splitEntries(draft.typedIssuer),
      ];
      const allowedIssuers = { self: [repo], specific: issuers, anyone: null };
      const result = await createBadge(repo, {
        title: draft.title,
        badgeType: getBadgeType(draft),
        description: draft.description,
        icon: draft.icon instanceof Blob ? draft.icon : null,
        allowedIssuers: allowedIssuers[draft.issuerPolicy],
      });
      if (!result.ok) return result;
      return {
        ok: true,
        href: `${getWorkspaceHref(repo)}/badges/awarded`,
        done: "Badge created",
        indexed: result.indexed,
      };
    },
    lost: "We couldn't confirm whether the badge was created. Reload to check.",
  });

  return (
    <form.AppForm>
      <form.Form className="record-form">
        <div className="record-form-columns">
          <div className="record-form-main">
            <div className="badge-form-row">
              <form.AppField
                name="title"
                validators={{
                  onDynamic: createRequiredRule(
                    "Add a title for the badge.",
                    checkBadgeField.title,
                  ),
                }}
              >
                {(field) => (
                  <field.TextField label="Title (required)" placeholder="e.g. Verified Steward" />
                )}
              </form.AppField>
              <form.Field name="preset">
                {(field) => (
                  <Field label="Type">
                    {(wiring) => (
                      <Select
                        {...wiring}
                        value={field.state.value}
                        onChange={(event) => field.handleChange(event.currentTarget.value)}
                      >
                        {BADGE_TYPES.map((option) => (
                          <option key={option.value} value={option.value}>
                            {option.label}
                          </option>
                        ))}
                      </Select>
                    )}
                  </Field>
                )}
              </form.Field>
            </div>

            <form.Subscribe selector={(state) => state.values.preset === "custom"}>
              {(custom) =>
                custom && (
                  <form.AppField
                    name="customType"
                    validators={{
                      onDynamic: createRequiredRule(
                        "Enter a badge type.",
                        checkBadgeField.badgeType,
                      ),
                    }}
                  >
                    {(field) => (
                      <field.TextField label="Custom type (required)" placeholder="e.g. grantee" />
                    )}
                  </form.AppField>
                )
              }
            </form.Subscribe>

            <form.AppField
              name="description"
              validators={{
                onDynamic: createTextRule(checkBadgeField.description),
              }}
            >
              {(field) => (
                <field.TextField
                  label="Description"
                  description="What earning this badge represents."
                  rows={4}
                  limit={badgeFieldLimits.description.maxGraphemes}
                />
              )}
            </form.AppField>

            <form.Field name="issuerPolicy">
              {(field) => (
                <Field
                  label="Who can award this badge"
                  description={POLICY_HINTS[field.state.value]}
                >
                  {() => (
                    <SegmentedControl
                      label="Who can award this badge"
                      options={[
                        { value: "self", label: "Only this account" },
                        { value: "specific", label: "Specific accounts" },
                        { value: "anyone", label: "Anyone" },
                      ]}
                      value={field.state.value}
                      onChange={(next) => field.handleChange(next as IssuerPolicy)}
                    />
                  )}
                </Field>
              )}
            </form.Field>

            <form.Subscribe selector={(state) => state.values.issuerPolicy === "specific"}>
              {(specific) =>
                specific && (
                  <div className="badge-issuers-panel">
                    <form.Field name="includeSelf">
                      {(field) => (
                        <Checkbox
                          label="Include this account"
                          checked={field.state.value}
                          onChange={(event) => field.handleChange(event.currentTarget.checked)}
                        />
                      )}
                    </form.Field>

                    <form.Field
                      name="issuers"
                      validators={{
                        onChangeListenTo: ["includeSelf", "typedIssuer"],
                        onDynamic: ({ value, fieldApi }) => {
                          const { includeSelf, typedIssuer } = fieldApi.form.state.values;
                          const count =
                            (includeSelf ? 1 : 0) + value.length + splitEntries(typedIssuer).length;
                          if (count === 0)
                            return "Add at least one account allowed to award this badge.";
                          return count > MAX_ALLOWED_ISSUERS
                            ? `Choose at most ${MAX_ALLOWED_ISSUERS} accounts.`
                            : undefined;
                        },
                      }}
                    >
                      {(field) => (
                        <form.Subscribe selector={(state) => state.values.includeSelf}>
                          {(includeSelf) => (
                            // A field of its own, so that typing checks the accounts again.
                            <form.Field name="typedIssuer">
                              {(typed) => (
                                <AccountsField
                                  label="Add allowed accounts"
                                  description="Search by name or @username, or paste a username, profile link, or Permanent ID."
                                  placeholder="Search by name, @username, or did:plc:…"
                                  listLabel="Allowed accounts"
                                  error={field.state.meta.errors[0]}
                                  max={MAX_ALLOWED_ISSUERS - (includeSelf ? 1 : 0)}
                                  accounts={field.state.value}
                                  typed={typed.state.value}
                                  onTyped={typed.handleChange}
                                  onChange={(accounts) => {
                                    // The account itself is the checkbox above.
                                    const others = accounts.filter(({ value }) => value !== repo);
                                    if (others.length < accounts.length)
                                      form.setFieldValue("includeSelf", true);
                                    field.handleChange(others);
                                  }}
                                />
                              )}
                            </form.Field>
                          )}
                        </form.Subscribe>
                      )}
                    </form.Field>
                  </div>
                )
              }
            </form.Subscribe>
          </div>

          <aside className="record-form-details" aria-label="Preview and icon">
            <form.Subscribe selector={(state) => state.values}>
              {(draft) => <BadgePreview draft={draft} />}
            </form.Subscribe>

            <form.AppField
              name="icon"
              validators={{ onDynamic: ({ value }) => getImageProblem(value, iconLimits) }}
            >
              {(field) => (
                <field.ImageField
                  label="Icon"
                  shape="square"
                  crop="badge"
                  limits={iconLimits}
                  dropLabel="Choose an icon or drop one here"
                />
              )}
            </form.AppField>
          </aside>
        </div>

        <form.PublishBar labels={LABELS} label="Create badge" cancelHref={cancelHref} />
      </form.Form>
    </form.AppForm>
  );
}

/** How the badge will look in lists: its icon, title and type, as they are typed. */
function BadgePreview({ draft }: { draft: BadgeDraft }) {
  const icon = draft.icon instanceof Blob ? draft.icon : null;
  const iconUrl = useObjectUrl(icon);
  const typeLabel =
    draft.preset === "custom"
      ? draft.customType.trim() || "Custom"
      : (BADGE_TYPES.find((option) => option.value === draft.preset)?.label ?? draft.preset);
  return (
    <div className="record-form-image">
      <span className="record-form-legend">Preview</span>
      <section className="badge-live-preview" aria-label="Badge preview">
        <span className="badge-preview-icon" aria-hidden>
          {iconUrl ? (
            // biome-ignore lint/performance/noImgElement: local File object URL preview
            <img src={iconUrl} alt="" />
          ) : (
            <Badge size={20} strokeWidth={1.6} />
          )}
        </span>
        <div className="badge-preview-text">
          <span className="badge-preview-title" dir="auto">
            {draft.title.trim() || "Badge title"}
          </span>
          <span className="badge-preview-meta">{typeLabel}</span>
        </div>
      </section>
    </div>
  );
}
