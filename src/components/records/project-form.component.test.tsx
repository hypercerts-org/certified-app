import { renderWithQuery } from "@test/render";
import { screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ProjectDraft, PublishProjectResult } from "@/actions/project";
import { ProjectForm, type StoredProject } from "./project-form";

const mocks = {
  push: vi.fn<(href: string) => void>(),
  toast: vi.fn<(message: string) => void>(),
  publishProject: vi.fn<(repo: string, draft: ProjectDraft) => Promise<PublishProjectResult>>(),
  updateProject:
    vi.fn<
      (
        uri: string,
        cid: string,
        draft: ProjectDraft,
        keptDescription: boolean,
      ) => Promise<PublishProjectResult>
    >(),
  uploadDocumentImage: vi.fn(),
};

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mocks.push }),
}));

vi.mock("sonner", () => ({
  toast: (message: string) => mocks.toast(message),
}));

vi.mock("@/actions/project", () => ({
  publishProject: (...args: [string, ProjectDraft]) => mocks.publishProject(...args),
  updateProject: (...args: [string, string, ProjectDraft, boolean]) => mocks.updateProject(...args),
  uploadDocumentImage: (...args: unknown[]) => mocks.uploadDocumentImage(...args),
}));

vi.mock("@/components/leaflet/leaflet-editor-dynamic", () => ({
  default: ({
    id,
    value,
    onChange,
    ariaLabel,
  }: {
    id?: string;
    value: string;
    onChange: (next: unknown) => void;
    ariaLabel?: string;
  }) => (
    <textarea
      id={id}
      aria-label={ariaLabel ?? "Description"}
      value={typeof value === "string" ? value : ""}
      onChange={(e) => onChange(e.currentTarget.value)}
    />
  ),
}));

vi.mock("@/components/maps/location-picker", () => ({
  LocationField: ({ label, error }: { label: string; error?: string }) => (
    <div>
      {label}
      {error && <p>{error}</p>}
    </div>
  ),
}));

const REPO = "did:plc:projectowner111111111111";

const PROJECT: StoredProject = {
  uri: `at://${REPO}/org.hypercerts.collection/3lproject1`,
  cid: "bafyreiprojectcid1",
  keptDescription: false,
  initial: {
    title: "Coastal Kelp Project",
    shortDescription: "Restoring kelp beds.",
    description: "",
    avatar: null,
    banner: null,
    location: null,
  },
};

beforeEach(() => {
  vi.resetAllMocks();
});

describe("ProjectForm", () => {
  it("shows the server's error on the location, and clears it so retries are not bricked", async () => {
    mocks.updateProject
      .mockResolvedValueOnce({
        ok: false,
        message: "Some fields need attention.",
        fields: {
          location: "That saved location could not be found. Pick another location.",
        },
      })
      .mockResolvedValueOnce({
        ok: true,
        href: `/${REPO}/projects/3lproject1`,
        indexed: true,
      });

    const { user } = renderWithQuery(
      <ProjectForm repo={REPO} places={[]} cancelHref="/work" project={PROJECT} />,
    );

    await user.click(screen.getByRole("button", { name: "Save changes" }));

    expect(
      await screen.findByText("That saved location could not be found. Pick another location."),
    ).toBeInTheDocument();
    expect(screen.getByText("Some fields need attention.")).toBeInTheDocument();

    // Edit title and retry: the stale server location error must clear instead of bricking submit.
    const title = screen.getByLabelText("Title (required)");
    await user.clear(title);
    await user.type(title, "Coastal Kelp Project v2");
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    expect(
      screen.queryByText("That saved location could not be found. Pick another location."),
    ).not.toBeInTheDocument();
    expect(mocks.updateProject).toHaveBeenCalledTimes(2);
    expect(mocks.push).toHaveBeenCalledWith(`/${REPO}/projects/3lproject1`);
  });

  // The page stays mounted, hidden, after leaving it: the choice to replace the description must go
  // with the rest of the draft, or the next save would delete the stored one.
  it("keeps a description from another app when the edit that replaced it was discarded", async () => {
    mocks.updateProject.mockResolvedValueOnce({ ok: true, href: "/project", indexed: true });
    const { user } = renderWithQuery(
      <ProjectForm
        repo={REPO}
        places={[]}
        cancelHref="/work"
        project={{ ...PROJECT, keptDescription: true, keptDescriptionPreview: "Kelp, at length." }}
      />,
    );
    await user.click(screen.getByRole("button", { name: "Edit as plain text" }));
    expect(screen.getByLabelText("Project description")).toHaveValue("Kelp, at length.");
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await user.click(screen.getByRole("button", { name: "Discard" }));

    expect(screen.getByRole("button", { name: "Edit as plain text" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(mocks.updateProject).toHaveBeenCalledExactlyOnceWith(
      PROJECT.uri,
      PROJECT.cid,
      PROJECT.initial,
      true,
    );
  });

  it("publishes a new project with required title and short description", async () => {
    mocks.publishProject.mockResolvedValueOnce({
      ok: true,
      href: `/${REPO}/projects/3lnew`,
      indexed: true,
    });

    const { user } = renderWithQuery(<ProjectForm repo={REPO} places={[]} cancelHref="/work" />);

    await user.type(screen.getByLabelText("Title (required)"), "Urban Shade Canopy");
    await user.type(
      screen.getByLabelText("Short description (required)"),
      "Planting shade trees across transit corridors.",
    );
    await user.click(screen.getByRole("button", { name: "Publish project" }));

    expect(mocks.publishProject).toHaveBeenCalledTimes(1);
    expect(mocks.publishProject).toHaveBeenCalledWith(
      REPO,
      expect.objectContaining({
        title: "Urban Shade Canopy",
        shortDescription: "Planting shade trees across transit corridors.",
      }),
    );
    expect(mocks.push).toHaveBeenCalledWith(`/${REPO}/projects/3lnew`);
  });
});
