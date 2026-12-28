import { renderWithQuery } from "@test/render";
import { screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ProjectDraft } from "@/actions/project";
import { ProjectForm } from "./project-form";
import type { PublishResult } from "./record-form";

const mocks = {
  push: vi.fn<(href: string) => void>(),
  toast: vi.fn<(message: string) => void>(),
  publishProject: vi.fn<(repo: string, draft: ProjectDraft) => Promise<PublishResult>>(),
  updateProject:
    vi.fn<
      (
        repo: string,
        rkey: string,
        cid: string,
        draft: ProjectDraft,
        keptDescription: boolean,
      ) => Promise<PublishResult>
    >(),
  uploadProjectDocumentImage: vi.fn(),
};

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mocks.push }),
}));

vi.mock("sonner", () => ({
  toast: (message: string) => mocks.toast(message),
}));

vi.mock("@/actions/project", () => ({
  publishProject: (...args: [string, ProjectDraft]) => mocks.publishProject(...args),
  updateProject: (...args: [string, string, string, ProjectDraft, boolean]) =>
    mocks.updateProject(...args),
  uploadProjectDocumentImage: (...args: unknown[]) => mocks.uploadProjectDocumentImage(...args),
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
  LocationField: ({ label }: { label: string }) => <div>{label}</div>,
}));

const REPO = "did:plc:projectowner111111111111";

const EDITING = {
  uri: `at://${REPO}/org.hypercerts.collection/3lproject1`,
  cid: "bafyreiprojectcid1",
  keptDescription: false,
  initial: {
    title: "Coastal Kelp Project",
    shortDescription: "Restoring kelp beds.",
    description: "",
    avatar: null,
    banner: null,
    activities: [`at://${REPO}/org.hypercerts.claim.activity/3lact1`],
    location: null,
  },
};

beforeEach(() => {
  vi.resetAllMocks();
});

describe("ProjectForm", () => {
  it("renders server fields.activities errors and clears them so retries are not bricked", async () => {
    mocks.updateProject
      .mockResolvedValueOnce({
        ok: false,
        message: "Some fields need attention.",
        fields: {
          activities: "One or more chosen activities could not be found. Reload and try again.",
        },
      })
      .mockResolvedValueOnce({
        ok: true,
        href: `/${REPO}/projects/3lproject1`,
        done: "Changes saved",
      });

    const { user } = renderWithQuery(
      <ProjectForm repo={REPO} places={[]} cancelHref="/work" editing={EDITING} />,
    );

    await user.click(screen.getByRole("button", { name: "Save changes" }));

    expect(
      await screen.findByText(
        "One or more chosen activities could not be found. Reload and try again.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByText("Some fields need attention.")).toBeInTheDocument();

    // Edit title and retry: the stale server activities error must clear instead of bricking submit.
    const title = screen.getByLabelText("Title (required)");
    await user.clear(title);
    await user.type(title, "Coastal Kelp Project v2");
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    expect(
      screen.queryByText("One or more chosen activities could not be found. Reload and try again."),
    ).not.toBeInTheDocument();
    expect(mocks.updateProject).toHaveBeenCalledTimes(2);
    expect(mocks.push).toHaveBeenCalledWith(`/${REPO}/projects/3lproject1`);
  });

  it("publishes a new project with required title and short description", async () => {
    mocks.publishProject.mockResolvedValueOnce({
      ok: true,
      href: `/${REPO}/projects/3lnew`,
      done: "Project published",
    });

    const { user } = renderWithQuery(<ProjectForm repo={REPO} places={[]} cancelHref="/work" />);

    await user.type(screen.getByLabelText("Title (required)"), "Urban Shade Canopy");
    await user.type(
      screen.getByLabelText("Short description (required)"),
      "Planting shade trees across transit corridors.",
    );
    await user.click(screen.getByRole("button", { name: "Publish project" }));

    expect(mocks.publishProject).toHaveBeenCalledTimes(1);
    expect(mocks.push).toHaveBeenCalledWith(`/${REPO}/projects/3lnew`);
  });
});
