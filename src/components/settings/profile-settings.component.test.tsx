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

function renderSettings() {
  return renderWithQuery(
    <ProfileSettings
      repo="did:plc:kelptrust111111111111111"
      handle="kelp.example"
      isGroup
      initialProfile={PROFILE}
      initialOrganization={ORGANIZATION}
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
