"use client";

// The form that creates a badge definition (`app.certified.badge.definition`)
// in `repo`, on the shared record form (record-form): fields on the left, a
// live preview and the icon on the right, then Cancel and Create. Each field is
// checked with the lexicon's limits (lib/forms/badge-rules), the ones the server
// checks too.

import {
  Avatar,
  Button,
  Checkbox,
  Field,
  SegmentedControl,
  Select,
} from "@hypercerts-org/ui-react";
import { useStore } from "@tanstack/react-form";
import { useRef, useState } from "react";
import { createBadge } from "@/actions/badge";
import { avatarOf } from "@/components/accounts/actor";
import { ActorPicker } from "@/components/accounts/actor-picker";
import { Badge, Plus, X } from "@/components/icons";
import { useRecordForm } from "@/components/records/record-form";
import { useObjectUrl } from "@/hooks/use-object-url";
import { badgeFieldLimits, checkBadgeField, iconLimits } from "@/lib/forms/badge-rules";
import type { ImageChoice } from "@/lib/forms/image-choice";
import { imageProblem } from "@/lib/forms/image-choice";
import { workspaceHref } from "@/lib/navigation/routes";
import type { SearchActorHit } from "@/server/hypercerts/search";

const BADGE_TYPES = [
  { value: "certification", label: "Certification" },
  { value: "verification", label: "Verification" },
  { value: "recognition", label: "Recognition" },
  { value: "participation", label: "Participation" },
  { value: "affiliation", label: "Affiliation" },
  { value: "endorsement", label: "Endorsement" },
  { value: "custom", label: "Other…" },
] as const;

const MAX_ALLOWED_ISSUERS = 100;

type IssuerPolicy = "self" | "specific" | "anyone";

const POLICY_HINTS: Record<IssuerPolicy, string> = {
  self: "Only this account can hand out this badge.",
  specific: "Only the accounts listed below can hand out this badge.",
  anyone: "Any account on Certified can hand out this badge.",
};

type AddedIssuer = {
  /** Deduplication key (DID when picked/pasted as DID, else lowercased input). */
  key: string;
  /** Value submitted to the server (DID, handle, or profile URL). */
  value: string;
  label: string;
  handle: string | null;
  avatarUrl: string | null;
  isOrganization: boolean;
};

type BadgeDraft = {
  title: string;
  preset: string;
  customType: string;
  description: string;
  issuerPolicy: IssuerPolicy;
  includeSelf: boolean;
  issuers: AddedIssuer[];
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
const badgeTypeOf = (draft: BadgeDraft) =>
  draft.preset === "custom" ? draft.customType.trim() : draft.preset;

/** An account the issuer picker found, as an allowed issuer. */
function issuerOf(actor: SearchActorHit): AddedIssuer {
  return {
    key: actor.did,
    value: actor.did,
    label: actor.displayName || (actor.handle ? `@${actor.handle}` : actor.did),
    handle: actor.handle,
    avatarUrl: actor.avatarUrl,
    isOrganization: actor.isOrganization,
  };
}

/** What was typed in the issuer picker (a handle, link or DID), as an allowed issuer. */
function typedIssuer(raw: string): AddedIssuer {
  return {
    key: raw.replace(/^@/, "").toLowerCase(),
    value: raw,
    label: raw,
    handle: null,
    avatarUrl: null,
    isOrganization: false,
  };
}

/** True when `issuer` is already in `list`, by DID, typed text or handle. */
function listed(list: AddedIssuer[], issuer: AddedIssuer): boolean {
  return list.some(
    (item) =>
      item.key === issuer.key ||
      item.key === issuer.value ||
      (item.handle !== null && item.handle.toLowerCase() === issuer.key),
  );
}

export function BadgeForm({ repo, cancelHref }: { repo: string; cancelHref: string }) {
  // What is typed in the issuer picker but not added yet: sent along on Create.
  const [issuerInput, setIssuerInput] = useState("");
  const typed = useRef("");
  typed.current = issuerInput.trim();

  const { form, formProps, failure } = useRecordForm({
    defaultValues: EMPTY,
    publish: async (draft) => {
      const data = new FormData();
      data.set("title", draft.title.trim());
      data.set("badgeType", badgeTypeOf(draft));
      if (draft.description.trim()) data.set("description", draft.description.trim());
      data.set("issuerPolicy", draft.issuerPolicy);
      if (draft.issuerPolicy === "specific") {
        const base = [
          ...(draft.includeSelf ? [repo] : []),
          ...draft.issuers.map((item) => item.value),
        ];
        const allowed =
          typed.current && base.length < MAX_ALLOWED_ISSUERS ? [...base, typed.current] : base;
        data.set("allowedIssuers", JSON.stringify(allowed));
      }
      if (draft.icon instanceof Blob) data.set("icon", draft.icon);
      const result = await createBadge(repo, data);
      if (!result.ok) return result;
      return {
        ok: true,
        href: `${workspaceHref(repo)}/badges/awarded`,
        done: "Badge created",
        indexed: result.indexed,
      };
    },
    labelOf: (name) => LABELS[name] ?? name,
    lost: "We couldn't confirm whether the badge was created. Reload to check.",
  });
  // The issuer list's problem shows once Create was pressed, like the other fields'.
  const attempted = useStore(form.store, (state) => state.submissionAttempts > 0);
  const includeSelf = useStore(form.store, (state) => state.values.includeSelf);
  const issuersCount = useStore(form.store, (state) => state.values.issuers.length);

  return (
    <form {...formProps} className="record-form">
      <form.AppForm>
        <div className="record-form-columns">
          <div className="record-form-main">
            <div className="badge-form-row">
              <form.AppField
                name="title"
                validators={{
                  onDynamic: ({ value }) =>
                    value.trim()
                      ? checkBadgeField.title({ value: value.trim() })
                      : "Add a title for the badge.",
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
                      onDynamic: ({ value }) =>
                        value.trim()
                          ? checkBadgeField.badgeType({ value: value.trim() })
                          : "Enter a badge type.",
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
                onDynamic: ({ value }) => checkBadgeField.description({ value: value.trim() }),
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
                          disabled={!field.state.value && issuersCount >= MAX_ALLOWED_ISSUERS}
                          onChange={(event) => {
                            const checked = event.currentTarget.checked;
                            if (checked && issuersCount + 1 >= MAX_ALLOWED_ISSUERS) {
                              typed.current = "";
                              setIssuerInput("");
                            }
                            field.handleChange(checked);
                          }}
                        />
                      )}
                    </form.Field>

                    <form.Field
                      name="issuers"
                      mode="array"
                      validators={{
                        onChangeListenTo: ["includeSelf", "issuerPolicy"],
                        onDynamic: ({ value, fieldApi }) => {
                          if (fieldApi.form.getFieldValue("issuerPolicy") !== "specific") {
                            return undefined;
                          }
                          const selfIncluded = fieldApi.form.getFieldValue("includeSelf");
                          if ((selfIncluded ? 1 : 0) + value.length > MAX_ALLOWED_ISSUERS) {
                            return `You can allow up to ${MAX_ALLOWED_ISSUERS} accounts.`;
                          }
                          return !selfIncluded && value.length === 0 && !typed.current
                            ? "Add at least one account allowed to award this badge."
                            : undefined;
                        },
                      }}
                    >
                      {(list) => {
                        const full =
                          (includeSelf ? 1 : 0) + list.state.value.length >= MAX_ALLOWED_ISSUERS;
                        const add = (issuer: AddedIssuer) => {
                          typed.current = "";
                          setIssuerInput("");
                          if (issuer.key === repo || issuer.value === repo) {
                            if (!includeSelf && list.state.value.length >= MAX_ALLOWED_ISSUERS) {
                              return;
                            }
                            form.setFieldValue("includeSelf", true);
                            return;
                          }
                          if (full || listed(list.state.value, issuer)) return;
                          list.pushValue(issuer);
                        };
                        const error = attempted
                          ? (list.state.meta.errors.find(Boolean) as string | undefined)
                          : undefined;
                        return (
                          <>
                            <Field
                              label="Add allowed accounts"
                              description="Search by name or @username, or paste a username, profile link, or Permanent ID."
                              error={error}
                            >
                              {(wiring) => (
                                <div className="badge-issuers-add-row">
                                  <div className="badge-issuers-picker">
                                    <ActorPicker
                                      {...wiring}
                                      label="Add allowed account"
                                      placeholder="Search by name, @username, or did:plc:…"
                                      value={issuerInput}
                                      onChange={(next) => {
                                        typed.current = next.trim();
                                        setIssuerInput(next);
                                        void list.validate("change");
                                      }}
                                      onSelectActor={(actor) => add(issuerOf(actor))}
                                      disabled={full}
                                    />
                                  </div>
                                  <Button
                                    type="button"
                                    variant="secondary"
                                    disabled={!issuerInput.trim() || full}
                                    onClick={() => add(typedIssuer(issuerInput.trim()))}
                                  >
                                    <Plus size={15} aria-hidden />
                                    Add
                                  </Button>
                                </div>
                              )}
                            </Field>

                            {list.state.value.length > 0 && (
                              <ul
                                className="badge-issuers-list divided"
                                aria-label="Allowed accounts"
                              >
                                {list.state.value.map((issuer, index) => (
                                  <li key={issuer.key} className="badge-issuer-row">
                                    <div className="badge-issuer-identity">
                                      <Avatar
                                        {...avatarOf({
                                          did: issuer.value,
                                          displayName: issuer.label,
                                          handle: issuer.handle,
                                          avatarUrl: issuer.avatarUrl,
                                          isOrganization: issuer.isOrganization,
                                        })}
                                        size="sm"
                                      />
                                      <div className="badge-issuer-text">
                                        <span className="badge-issuer-name" dir="auto">
                                          {issuer.label}
                                        </span>
                                        {issuer.handle && (
                                          <span className="badge-issuer-handle">
                                            @{issuer.handle}
                                          </span>
                                        )}
                                      </div>
                                    </div>
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="icon"
                                      aria-label={`Remove ${issuer.label}`}
                                      onClick={() => list.removeValue(index)}
                                    >
                                      <X size={15} aria-hidden />
                                    </Button>
                                  </li>
                                ))}
                              </ul>
                            )}
                          </>
                        );
                      }}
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
              validators={{ onDynamic: ({ value }) => imageProblem(value, iconLimits) }}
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

        <form.PublishBar label="Create badge" cancelHref={cancelHref} failure={failure} />
      </form.AppForm>
    </form>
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
