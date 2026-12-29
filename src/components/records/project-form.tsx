"use client";

// The project form, for a new project or (`project`) an existing one. A
// project is an org.hypercerts.collection of type "project". The form is what
// tells people what to fix (lib/forms/project-rules, lib/forms/form-rules);
// the server only refuses what it wouldn't send. A new project starts with a
// default activity created by the SDK.

import { Button } from "@hypercerts-org/ui-react";
import { useSelector } from "@tanstack/react-form";
import { type ProjectDraft, publishProject, updateProject } from "@/actions/project";
import { LocationField } from "@/components/maps/location-picker";
import { DescriptionField } from "@/components/records/description-field";
import { KeptField, useRecordForm } from "@/components/records/record-form";
import { getDescriptionProblem } from "@/lib/forms/description-draft";
import { getTitleProblem, TITLE_MIN } from "@/lib/forms/form-rules";
import { getImageProblem } from "@/lib/forms/image-choice";
import { getLocationProblem } from "@/lib/forms/location-choice";
import {
  avatarLimits,
  bannerLimits,
  checkProjectField,
  getShortDescriptionProblem,
  projectFieldLimits,
} from "@/lib/forms/project-rules";
import type { AtUri, Did } from "@/lib/records/identifiers";
import type { SavedPlace } from "@/server/hypercerts/queries";

const titleLimit = projectFieldLimits.title.maxGraphemes;
const summaryLimit = projectFieldLimits.shortDescription.maxGraphemes;

const EMPTY: ProjectDraft = {
  title: "",
  shortDescription: "",
  description: "",
  avatar: null,
  banner: null,
  location: null,
};

const LABELS: Record<string, string> = {
  title: "Title",
  shortDescription: "Short description",
  description: "Description",
  avatar: "Project avatar",
  banner: "Banner image",
  location: "Location",
};

/** An existing project to edit: its record, the version read, and its values. */
export type StoredProject = {
  uri: AtUri;
  cid: string;
  initial: ProjectDraft;
  /** The description is in another app's format, kept as stored. */
  keptDescription: boolean;
  /** Plain-text preview of a kept rich-text description, when readable. */
  keptDescriptionPreview?: string | null;
};

/**
 * A new project for account `repo` (the workspace's): the user's own, or an
 * organization's; or, with `project`, one of its projects. `cancelHref` is
 * where Cancel leads.
 */
export function ProjectForm({
  repo,
  places,
  cancelHref,
  project,
}: {
  repo: Did;
  /** The account's published places, to pick again. */
  places: SavedPlace[];
  cancelHref: string;
  project?: StoredProject;
}) {
  const form = useRecordForm({
    defaultValues: {
      ...(project ? project.initial : EMPTY),
      // The description is in another app's format. Part of the form, so that discarding or
      // saving brings it back along with the values.
      keptDescription: Boolean(project?.keptDescription),
    },
    publish: ({ keptDescription, ...values }) =>
      project
        ? updateProject(project.uri, project.cid, values, keptDescription)
        : publishProject(repo, values),
    lost: project
      ? "We couldn't confirm whether your changes were saved. Reload the project before trying again."
      : "We couldn't confirm whether the project was published. Check your workspace before trying again.",
  });
  const keptDescription = useSelector(form.store, (state) => state.values.keptDescription);
  // A new project starts with an activity made from it, which needs a short description.
  const summaryRequired = !project;

  return (
    <form.AppForm>
      <form.Form className="record-form">
        <form.AppField
          name="banner"
          validators={{ onDynamic: ({ value }) => getImageProblem(value, bannerLimits) }}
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
                onDynamic: ({ value }) => getTitleProblem(value, checkProjectField.title),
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
                onDynamic: ({ value }) => getShortDescriptionProblem(value, summaryRequired),
              }}
            >
              {(field) => (
                <field.TextField
                  label={summaryRequired ? "Short description (required)" : "Short description"}
                  description="What the project is about, in a sentence or two."
                  rows={3}
                  limit={summaryLimit}
                />
              )}
            </form.AppField>

            {keptDescription ? (
              <KeptField label="Description">
                {project?.keptDescriptionPreview && (
                  <div className="record-form-kept-preview">{project.keptDescriptionPreview}</div>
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
                      form.setFieldValue("description", project?.keptDescriptionPreview ?? "");
                      form.setFieldValue("keptDescription", false);
                    }}
                  >
                    Edit as plain text
                  </Button>
                </div>
              </KeptField>
            ) : (
              <form.AppField
                name="description"
                validators={{ onDynamic: ({ value }) => getDescriptionProblem(value) }}
              >
                {(field) => {
                  const error = field.state.meta.errors.find(Boolean) as string | undefined;
                  return (
                    <DescriptionField
                      repo={repo}
                      value={field.state.value}
                      onChange={field.handleChange}
                      error={error}
                      description="Add headings, lists, links, images, or videos to tell your project's story."
                      placeholder="Its goals, who is involved, where it stands..."
                      ariaLabel="Project description"
                    />
                  );
                }}
              </form.AppField>
            )}
          </div>

          <aside className="record-form-details" aria-label="Details">
            <form.AppField
              name="avatar"
              validators={{
                onDynamic: ({ value }) => getImageProblem(value, avatarLimits),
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
              validators={{ onDynamic: ({ value }) => getLocationProblem(value, repo) }}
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

        <form.PublishBar
          labels={LABELS}
          label={project ? "Save changes" : "Publish project"}
          cancelHref={cancelHref}
          editing={Boolean(project)}
        />
      </form.Form>
    </form.AppForm>
  );
}
