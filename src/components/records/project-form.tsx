"use client";

// The project form, for a new project or (`editing`) an existing one. A
// project is an org.hypercerts.collection of type "project". Its fields are
// validated with their schemas from the lexicon and the rules shared with the
// server (lib/forms/project-rules, lib/forms/form-rules), on the fields and publish flow
// in record-form. A new project starts with a default activity created by the
// SDK.

import { Button, ErrorMessage, Field } from "@hypercerts-org/ui-react";
import { useCallback, useState } from "react";
import {
  type ProjectDraft,
  publishProject,
  updateProject,
  uploadProjectDocumentImage,
} from "@/actions/project";
import LeafletEditor from "@/components/leaflet/leaflet-editor-dynamic";
import { LocationField } from "@/components/maps/location-picker";
import { KeptField, useRecordForm } from "@/components/records/record-form";
import { fieldLabels, TITLE_MIN, titleProblem } from "@/lib/forms/form-rules";
import { imageProblem } from "@/lib/forms/image-choice";
import { locationProblem } from "@/lib/forms/location-choice";
import {
  avatarLimits,
  bannerLimits,
  checkProjectField,
  projectFieldLimits,
  shortDescriptionProblem,
} from "@/lib/forms/project-rules";
import type { LeafletBlobRef, LinearDocument } from "@/lib/leaflet/types";
import type { SavedPlace } from "@/server/hypercerts/queries";

const titleLimit = projectFieldLimits.title.maxGraphemes;
const summaryLimit = projectFieldLimits.shortDescription.maxGraphemes;

const EMPTY: ProjectDraft = {
  title: "",
  shortDescription: "",
  description: "",
  avatar: null,
  banner: null,
  activities: [],
  location: null,
};

const LABELS: Record<string, string> = {
  title: "Title",
  shortDescription: "Short description",
  description: "Description",
  avatar: "Project avatar",
  banner: "Banner image",
  activities: "Activities",
  location: "Location",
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

/**
 * A new project for account `repo` (the workspace's): the user's own, or an
 * organization's; or, with `editing`, one of its projects. `cancelHref` is
 * where Cancel leads.
 */
export function ProjectForm({
  repo,
  places,
  cancelHref,
  editing,
}: {
  repo: string;
  /** The account's published places, to pick again. */
  places: SavedPlace[];
  cancelHref: string;
  editing?: ProjectEditing;
}) {
  const rkey = editing?.uri.split("/")[4] ?? "";
  const [convertingDescription, setConvertingDescription] = useState(false);
  const keptDescription = Boolean(editing?.keptDescription) && !convertingDescription;
  const handleDocumentImageUpload = useCallback(
    async (file: File): Promise<LeafletBlobRef> => {
      const result = await uploadProjectDocumentImage(repo, file);
      if (!result.ok) throw new Error(result.message);
      return result.blob;
    },
    [repo],
  );
  const { form, formProps, failure } = useRecordForm({
    defaultValues: editing ? editing.initial : EMPTY,
    publish: (values) =>
      editing
        ? updateProject(repo, rkey, editing.cid, values, keptDescription)
        : publishProject(repo, values),
    labelOf: fieldLabels(LABELS),
    lost: editing
      ? "We couldn't confirm whether your changes were saved. Reload the project before trying again."
      : "We couldn't confirm whether the project was published. Check your workspace before trying again.",
  });
  // An existing project gets no default activity: its short description stays optional.
  const activityCount = (chosen: number) => (editing ? 1 : chosen);

  return (
    <form {...formProps} className="record-form">
      {/* The fields read the form's state (was Publish pressed?) from here. */}
      <form.AppForm>
        <form.AppField
          name="banner"
          validators={{ onDynamic: ({ value }) => imageProblem(value, bannerLimits) }}
        >
          {(field) => (
            <field.ImageField
              label="Banner image"
              description="Wide horizontal image (3:1) shown at the top of your project page."
              dropLabel="Drop a horizontal banner image here, or click to choose one"
              shape="banner"
              limits={bannerLimits}
            />
          )}
        </form.AppField>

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
                  label="Title (required)"
                  description={`At least ${TITLE_MIN} characters.`}
                  limit={titleLimit}
                />
              )}
            </form.AppField>

            <form.AppField
              name="shortDescription"
              validators={{
                onDynamic: ({ value, fieldApi }) =>
                  shortDescriptionProblem(
                    value,
                    activityCount(fieldApi.form.getFieldValue("activities").length),
                  ),
              }}
            >
              {(field) => (
                <form.Subscribe
                  selector={(state) => activityCount(state.values.activities.length) > 0}
                >
                  {(optional) => (
                    <field.TextField
                      label={optional ? "Short description" : "Short description (required)"}
                      description="What the project is about, in a sentence or two."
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
              <form.AppField name="description">
                {(field) => {
                  const error = field.state.meta.errors.find(Boolean) as string | undefined;
                  return (
                    <Field
                      label="Description"
                      description="Add headings, lists, links, images, or videos to tell your project's story."
                      error={error}
                    >
                      {(wiring) => (
                        <LeafletEditor
                          id={wiring.id}
                          ariaDescribedBy={wiring["aria-describedby"]}
                          invalid={wiring.invalid}
                          value={field.state.value as string | LinearDocument}
                          onChange={(next: LinearDocument) => field.handleChange(next)}
                          placeholder="Its goals, who is involved, where it stands..."
                          ariaLabel="Project description"
                          did={repo}
                          onImageUpload={handleDocumentImageUpload}
                        />
                      )}
                    </Field>
                  );
                }}
              </form.AppField>
            )}
          </div>

          <aside className="record-form-details" aria-label="Details">
            <form.AppField
              name="avatar"
              validators={{
                onDynamic: ({ value }) => imageProblem(value ?? null, avatarLimits),
              }}
            >
              {(field) => (
                <field.ImageField
                  label="Project avatar"
                  description="Square image (1:1) shown on project cards and previews."
                  dropLabel="Drop a square image here, or click to choose one"
                  shape="square"
                  limits={avatarLimits}
                />
              )}
            </form.AppField>

            <form.AppField
              name="location"
              validators={{ onDynamic: ({ value }) => locationProblem(value, repo) }}
            >
              {(field) => (
                <LocationField
                  label="Location"
                  value={field.state.value}
                  onChange={(next) => field.handleChange(next)}
                  saved={places}
                  error={field.state.meta.errors.find(Boolean) as string | undefined}
                />
              )}
            </form.AppField>
          </aside>
        </div>

        <form.Field name="activities">
          {(field) => {
            const activitiesError = field.state.meta.errors.find(Boolean) as string | undefined;
            return activitiesError ? <ErrorMessage live>{activitiesError}</ErrorMessage> : null;
          }}
        </form.Field>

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
