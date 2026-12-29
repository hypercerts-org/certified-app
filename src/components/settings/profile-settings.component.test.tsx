import { renderWithQuery } from "@test/render";
import { act, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import type { OrganizationDetails, ProfileDetails } from "@/server/hypercerts/write/repo-reads";
import { ProfileSettings } from "./profile-settings";

const mocks = vi.hoisted(() => ({ saveProfileFields: vi.fn(), saveOrganizationFields: vi.fn() }));

vi.mock("@/actions/profile", () => mocks);
vi.mock("@/components/maps/location-map", () => ({ LocationMap: () => null }));
vi.mock("@/components/maps/location-picker", () => ({ LocationField: () => null }));

const PROFILE: ProfileDetails = {
  cid: "first",
  displayName: "Kelp Trust",
  description: "Kelp.",
  website: "",
  avatarUrl: null,
  bannerUrl: null,
};
const ORGANIZATION: OrganizationDetails = {
  exists: true,
  cid: "org",
  legalName: "",
  logoUrl: null,
  publicEmail: "",
  organizationType: [],
  foundedDate: "",
  urls: [],
  locationUri: null,
  additionalLocationUris: [],
  longDescription: "",
  longDescriptionReadOnly: false,
  visibility: "public",
};

function renderSettings(
  overrides: { isGroup?: boolean; initialOrganization?: Partial<OrganizationDetails> } = {},
) {
  return renderWithQuery(
    <ProfileSettings
      repo="did:plc:kelptrust111111111111111"
      handle="kelp.example"
      isGroup={overrides.isGroup ?? true}
      initialProfile={PROFILE}
      initialOrganization={{ ...ORGANIZATION, ...overrides.initialOrganization }}
      savedLocations={[]}
      initialLocationName={null}
      initialLocationPoint={null}
    />,
  );
}

/** The Edit button of the row with this name. */
const editRow = (label: string) => {
  let row: HTMLElement | null = screen.getByText(label);
  while (row && !row.querySelector("button")) row = row.parentElement;
  return row?.querySelector("button") as HTMLElement;
};

beforeEach(() => {
  vi.resetAllMocks();
});

it("saves a second row from the version the first one left, not the one it replaced", async () => {
  let finishFirst = (_: unknown) => {};
  mocks.saveProfileFields
    .mockReturnValueOnce(new Promise((resolve) => (finishFirst = resolve)))
    .mockResolvedValueOnce({ ok: true, data: { ...PROFILE, cid: "third" } });
  const { user } = renderSettings();

  await user.click(editRow("Display name"));
  await user.type(screen.getByLabelText("Display name"), " Fund");
  await user.click(screen.getByRole("button", { name: "Save" }));

  await user.click(editRow("Bio"));
  await user.type(screen.getByLabelText("Bio"), " Lots.");
  // The first row, still saving, has a Save button too.
  await user.click(screen.getAllByRole("button", { name: "Save" }).at(-1) as HTMLElement);
  expect(mocks.saveProfileFields).toHaveBeenCalledTimes(1);

  await act(async () => finishFirst({ ok: true, data: { ...PROFILE, cid: "second" } }));
  expect(mocks.saveProfileFields).toHaveBeenCalledTimes(2);
  expect(mocks.saveProfileFields.mock.calls[1][0]).toMatchObject({
    expectedCid: "second",
    patch: { description: "Kelp. Lots." },
  });
});

// Creating an organization can't be undone, and its profile is refused as a whole for one such type.
it("says that an organization type is too long before anything is sent", async () => {
  const { user } = renderSettings();
  await user.click(editRow("Organization type"));
  await user.click(screen.getByLabelText("Other types"));
  await user.paste("x".repeat(101));
  await user.click(screen.getByRole("button", { name: "Save" }));

  expect(screen.getByLabelText("Other types")).toHaveAccessibleDescription(
    /at most 100 characters for each type/,
  );
  expect(mocks.saveOrganizationFields).not.toHaveBeenCalled();
});

it("edits an organization row, saves the patch, and shows the updated value", async () => {
  mocks.saveOrganizationFields.mockResolvedValueOnce({
    ok: true,
    data: { ...ORGANIZATION, cid: "org-2", legalName: "Kelp Trust Foundation" },
  });
  const { user } = renderSettings();

  await user.click(editRow("Legal name"));
  await user.type(screen.getByLabelText("Legal name"), "Kelp Trust Foundation");
  await user.click(screen.getByRole("button", { name: "Save" }));

  expect(mocks.saveOrganizationFields).toHaveBeenCalledExactlyOnceWith({
    repo: "did:plc:kelptrust111111111111111",
    expectedCid: "org",
    patch: { legalName: "Kelp Trust Foundation" },
  });
  expect(await screen.findByText("Kelp Trust Foundation")).toBeVisible();
});

it("preserves the user's draft on client validation failure and on server save error", async () => {
  mocks.saveOrganizationFields.mockResolvedValueOnce({
    ok: false,
    message: "Organization record changed elsewhere. Reload and try again.",
  });
  const { user } = renderSettings();

  await user.click(editRow("Public email"));
  const emailInput = screen.getByLabelText("Public contact email");
  await user.type(emailInput, "not-an-email");
  await user.click(screen.getByRole("button", { name: "Save" }));

  expect(emailInput).toHaveAccessibleDescription(/Enter a valid public email address\./);
  expect(emailInput).toHaveValue("not-an-email");
  expect(mocks.saveOrganizationFields).not.toHaveBeenCalled();

  await user.clear(emailInput);
  await user.type(emailInput, "hello@kelp.example");
  await user.click(screen.getByRole("button", { name: "Save" }));

  expect(await screen.findByRole("alert")).toHaveTextContent(/Organization record changed/);
  expect(emailInput).toHaveValue("hello@kelp.example");
});

it("discards unsaved changes on Cancel and reopens with the stored value", async () => {
  const { user } = renderSettings({
    initialOrganization: { legalName: "Kelp Trust Inc." },
  });

  await user.click(editRow("Legal name"));
  const input = screen.getByLabelText("Legal name");
  await user.clear(input);
  await user.type(input, "Discarded Name");
  await user.click(screen.getByRole("button", { name: "Cancel" }));

  expect(mocks.saveOrganizationFields).not.toHaveBeenCalled();
  expect(screen.getByText("Kelp Trust Inc.")).toBeVisible();

  await user.click(editRow("Legal name"));
  expect(screen.getByLabelText("Legal name")).toHaveValue("Kelp Trust Inc.");
});

it("toggles directory visibility between Public and Unlisted using the latest CID", async () => {
  mocks.saveOrganizationFields
    .mockResolvedValueOnce({
      ok: true,
      data: { ...ORGANIZATION, cid: "org-unlisted", visibility: "unlisted" },
    })
    .mockResolvedValueOnce({
      ok: true,
      data: { ...ORGANIZATION, cid: "org-public", visibility: "public" },
    });
  const { user } = renderSettings();

  expect(screen.getByText("Public")).toBeVisible();

  await user.click(editRow("Visibility"));
  await user.click(screen.getByRole("radio", { name: "Unlisted" }));
  await user.click(screen.getByRole("button", { name: "Save" }));

  expect(mocks.saveOrganizationFields).toHaveBeenNthCalledWith(1, {
    repo: "did:plc:kelptrust111111111111111",
    expectedCid: "org",
    patch: { visibility: "unlisted" },
  });
  expect(await screen.findByText("Unlisted")).toBeVisible();

  await user.click(editRow("Visibility"));
  await user.click(screen.getByRole("radio", { name: "Public" }));
  await user.click(screen.getByRole("button", { name: "Save" }));

  expect(mocks.saveOrganizationFields).toHaveBeenNthCalledWith(2, {
    repo: "did:plc:kelptrust111111111111111",
    expectedCid: "org-unlisted",
    patch: { visibility: "public" },
  });
  expect(await screen.findByText("Public")).toBeVisible();
});

it("reveals organization fields for a personal account when opting in", async () => {
  const { user } = renderSettings({
    isGroup: false,
    initialOrganization: { exists: false },
  });

  expect(screen.queryByText("Legal name")).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Add organization details" }));
  expect(screen.getByText("Legal name")).toBeVisible();
  expect(screen.getByText("Visibility")).toBeVisible();
});
