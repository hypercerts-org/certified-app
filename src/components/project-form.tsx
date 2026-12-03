"use client";

// The project form, for a new project or (`editing`) an existing one. A
// project groups activities, like a folder; it is an org.hypercerts.collection
// of type "project". Its fields are validated with their schemas from the
// lexicon and the rules shared with the server (lib/project-rules,
// lib/form-rules), on the fields and publish flow the activity form uses
// (record-form). A new project with no activities selected or added starts
// with one activity made automatically from it (the SDK's rule); adding 1+
// activities skips the automatic activity.

import {
  Button,
  Checkbox,
  ErrorMessage,
  Heading,
  SearchInput,
  Text,
} from "@hypercerts-org/ui-react";
import { Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { LocationField } from "@/components/location-picker";
import { KeptField, useRecordForm } from "@/components/record-form";
import { activityFieldLimits, checkField as checkActivityField } from "@/lib/activity-rules";
import { TITLE_MIN, titleProblem } from "@/lib/form-rules";
import {
  type NewProjectActivity,
  type ProjectDraft,
  publishProject,
  updateProject,
} from "@/lib/hypercerts/project-actions";
import type { SavedPlace } from "@/lib/hypercerts/queries";
import { imageProblem } from "@/lib/image-choice";
import { locationProblem } from "@/lib/location-choice";
import {
  bannerLimits,
  checkProjectField,
  projectFieldLimits,
  shortDescriptionProblem,
} from "@/lib/project-rules";

const titleLimit = projectFieldLimits.title.maxGraphemes;
const summaryLimit = projectFieldLimits.shortDescription.maxGraphemes;
const activityTitleLimit = activityFieldLimits.title.maxLength;
const activitySummaryLimit = activityFieldLimits.shortDescription.maxGraphemes;

const NO_NEW_ACTIVITY: NewProjectActivity = { title: "", shortDescription: "" };

const EMPTY: ProjectDraft = {
  title: "",
  shortDescription: "",
  description: "",
  banner: null,
  activities: [],
  newActivities: [],
  location: null,
};

const LABELS: Record<string, string> = {
  title: "Title",
  shortDescription: "Short description",
  description: "Description",
  banner: "Banner",
  activities: "Activities",
  location: "Location",
};
const labelOf = (name: string) => {
  const match = name.match(/^newActivities\[(\d+)\]\.(title|shortDescription)$/);
  if (match) {
    const n = Number(match[1]) + 1;
    return match[2] === "title" ? `Activity ${n} title` : `Activity ${n} short description`;
  }
  return LABELS[name] ?? name;
};

/** An existing project to edit: its record, the version read, and its values. */
export type ProjectEditing = {
  uri: string;
  cid: string;
  initial: ProjectDraft;
  /** The description is in another app's format, kept as stored. */
  keptDescription: boolean;
  /** Plain-text preview of a kept rich-text description, when readable. */
  keptDescriptionPreview?: string | null;
};

/** One of the account's activities, as the picker lists it. */
export type ActivityChoice = { uri: string; title: string; meta: string };

/** With more activities than this, the picker gets a search field. */
const SEARCH_FROM = 8;

/**
 * A new project for account `repo` (the workspace's): the user's own, or an
 * organization's; or, with `editing`, one of its projects. `activities` are
 * the account's own, to choose from; `cancelHref` is where Cancel leads.
 */
export function ProjectForm({
  repo,
  activities,
  places,
  cancelHref,
  editing,
}: {
  repo: string;
  activities: ActivityChoice[];
  /** The account's published places, to pick again. */
  places: SavedPlace[];
  cancelHref: string;
  editing?: ProjectEditing;
}) {
  const rkey = editing?.uri.split("/")[4] ?? "";
  const [convertingDescription, setConvertingDescription] = useState(false);
  const keptDescription = Boolean(editing?.keptDescription) && !convertingDescription;
  const { form, formProps, failure } = useRecordForm({
    defaultValues: editing ? { ...editing.initial, newActivities: [] } : EMPTY,
    publish: (values) =>
      editing
        ? updateProject(repo, rkey, editing.cid, values, keptDescription)
        : publishProject(repo, values),
    labelOf,
    lost: editing
      ? "We couldn't confirm whether your changes were saved. Reload the project before trying again."
      : "We couldn't confirm whether the project was published. Check your workspace before trying again.",
  });
  // An existing project gets no default activity: its short description stays optional.
  const activityCount = (chosen: number, added: number) => (editing ? 1 : chosen + added);

  return (
    <form {...formProps} className="record-form">
      {/* The fields read the form's state (was Publish pressed?) from here. */}
      <form.AppForm>
        <div className="record-form-columns">
          <div className="record-form-main">
            <form.AppField
              name="title"
              validators={{
                onDynamic: ({ value }) => titleProblem(value, checkProjectField.title),
              }}
            >
              {(field) => (
                <field.TextField
                  label="Title"
                  description={`At least ${TITLE_MIN} characters.`}
                  limit={titleLimit}
                />
              )}
            </form.AppField>

            <form.AppField
              name="shortDescription"
              validators={{
                onChangeListenTo: ["activities", "newActivities"],
                onDynamic: ({ value, fieldApi }) =>
                  shortDescriptionProblem(
                    value,
                    activityCount(
                      fieldApi.form.getFieldValue("activities").length,
                      (fieldApi.form.getFieldValue("newActivities") ?? []).length,
                    ),
                  ),
              }}
            >
              {(field) => (
                <form.Subscribe
                  selector={(state) =>
                    activityCount(
                      state.values.activities.length,
                      (state.values.newActivities ?? []).length,
                    ) > 0
                  }
                >
                  {(optional) => (
                    <field.TextField
                      label={optional ? "Short description (optional)" : "Short description"}
                      description={
                        optional
                          ? "What the project is about, in a sentence or two."
                          : "What the project is about, in a sentence or two. Required when no activities are added (used for the automatic activity)."
                      }
                      rows={3}
                      limit={summaryLimit}
                    />
                  )}
                </form.Subscribe>
              )}
            </form.AppField>

            {keptDescription ? (
              <KeptField label="Description">
                {editing?.keptDescriptionPreview && (
                  <div className="record-form-kept-preview">{editing.keptDescriptionPreview}</div>
                )}
                <span>
                  Saved in rich-text format from another editor. It stays as it is unless you
                  convert it to plain text.
                </span>
                <div className="record-form-row-actions">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      form.setFieldValue("description", editing?.keptDescriptionPreview ?? "");
                      setConvertingDescription(true);
                    }}
                  >
                    Edit as plain text
                  </Button>
                </div>
              </KeptField>
            ) : (
              <form.AppField
                name="description"
                validators={{
                  onDynamic: ({ value }) => checkProjectField.description({ value: value.trim() }),
                }}
              >
                {(field) => (
                  <field.TextField
                    label="Description (optional)"
                    description="Its goals, who is involved, where it stands."
                    rows={10}
                  />
                )}
              </form.AppField>
            )}

            <form.AppField name="activities">
              {(chosenField) => (
                <form.AppField name="newActivities" mode="array">
                  {(addedField) => {
                    const added = editing ? [] : (addedField.state.value ?? []);
                    const total = chosenField.state.value.length + added.length;
                    if (editing && activities.length === 0) return null;
                    return (
                      <section className="record-form-section" aria-labelledby="activities-heading">
                        <div className="section-heading">
                          <Heading level={2} size="heading" id="activities-heading">
                            Activities
                            {total > 0 && <span className="profile-section-count"> {total}</span>}
                          </Heading>
                          <Text tone="muted">
                            {editing
                              ? "Choose which of this account's activities belong in this project."
                              : total > 0
                                ? "Only the activities below will be included — no separate default activity will be created."
                                : "Add activities below or pick existing ones. With none added, one activity is created automatically from the project."}
                          </Text>
                        </div>

                        {!editing && added.length > 0 && (
                          <ul className="new-activity-rows divided">
                            {added.map((_, i) => (
                              // Rows have no identity of their own until filled in.
                              // biome-ignore lint/suspicious/noArrayIndexKey: TanStack Form addresses array rows by index
                              <li key={i} className="new-activity-row">
                                <div className="new-activity-fields">
                                  <form.AppField
                                    name={`newActivities[${i}].title`}
                                    validators={{
                                      onDynamic: ({ value }) =>
                                        titleProblem(value ?? "", checkActivityField.title),
                                    }}
                                  >
                                    {(field) => (
                                      <field.TextField
                                        label="Activity title"
                                        limit={activityTitleLimit}
                                      />
                                    )}
                                  </form.AppField>
                                  <form.AppField
                                    name={`newActivities[${i}].shortDescription`}
                                    validators={{
                                      onDynamic: ({ value }) => {
                                        const trimmed = (value ?? "").trim();
                                        return trimmed
                                          ? checkActivityField.shortDescription({
                                              value: trimmed,
                                            })
                                          : "Add a short description for this activity.";
                                      },
                                    }}
                                  >
                                    {(field) => (
                                      <field.TextField
                                        label="Short description"
                                        rows={2}
                                        limit={activitySummaryLimit}
                                      />
                                    )}
                                  </form.AppField>
                                </div>
                                <div className="contributor-remove">
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    aria-label={`Remove activity ${i + 1}`}
                                    onClick={() => addedField.removeValue(i)}
                                  >
                                    <Trash2 size={16} aria-hidden />
                                  </Button>
                                </div>
                              </li>
                            ))}
                          </ul>
                        )}
                        {!editing && (
                          <div className="record-form-row-actions">
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => addedField.pushValue({ ...NO_NEW_ACTIVITY })}
                            >
                              <Plus size={16} aria-hidden />
                              Add activity
                            </Button>
                          </div>
                        )}

                        <ActivityPicker
                          choices={activities}
                          chosen={chosenField.state.value}
                          onChange={(next) => chosenField.handleChange(next)}
                          error={chosenField.state.meta.errors.find(Boolean) as string | undefined}
                        />
                      </section>
                    );
                  }}
                </form.AppField>
              )}
            </form.AppField>
          </div>

          <aside className="record-form-details" aria-label="Details">
            <form.AppField
              name="banner"
              validators={{ onDynamic: ({ value }) => imageProblem(value, bannerLimits) }}
            >
              {(field) => <field.ImageField label="Banner (optional)" limits={bannerLimits} />}
            </form.AppField>

            <form.AppField
              name="location"
              validators={{ onDynamic: ({ value }) => locationProblem(value, repo) }}
            >
              {(field) => (
                <LocationField
                  label="Location (optional)"
                  value={field.state.value}
                  onChange={(next) => field.handleChange(next)}
                  saved={places}
                  error={field.state.meta.errors.find(Boolean) as string | undefined}
                />
              )}
            </form.AppField>
          </aside>
        </div>

        <form.PublishBar
          label={editing ? "Save changes" : "Publish project"}
          cancelHref={cancelHref}
          failure={failure}
          editing={Boolean(editing)}
        />
      </form.AppForm>
    </form>
  );
}

/**
 * The account's existing activities to include in the project, as checkboxes;
 * with many, a search narrows them.
 */
function ActivityPicker({
  choices,
  chosen,
  onChange,
  error,
}: {
  choices: ActivityChoice[];
  chosen: string[];
  onChange: (next: string[]) => void;
  error: string | undefined;
}) {
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const shown = q ? choices.filter((choice) => choice.title.toLowerCase().includes(q)) : choices;
  const toggle = (uri: string, on: boolean) =>
    onChange(on ? [...chosen, uri] : chosen.filter((item) => item !== uri));

  if (choices.length === 0 && !error) return null;

  return (
    <>
      {choices.length > SEARCH_FROM && (
        <SearchInput
          label="Search your activities"
          value={query}
          debounceMs={0}
          onChange={setQuery}
        />
      )}
      {choices.length > 0 && (
        <ul className="activity-choices divided">
          {shown.map((choice) => (
            <li key={choice.uri}>
              <Checkbox
                label={choice.title}
                description={choice.meta}
                checked={chosen.includes(choice.uri)}
                onChange={(event) => toggle(choice.uri, event.target.checked)}
              />
            </li>
          ))}
          {shown.length === 0 && (
            <li>
              <Text tone="muted">No activities match "{query.trim()}".</Text>
            </li>
          )}
        </ul>
      )}
      {error && <ErrorMessage live>{error}</ErrorMessage>}
    </>
  );
}
