import { renderWithQuery } from "@test/render";
import { screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { LocationField } from "./location-picker";

vi.mock("@/components/maps/location-map", () => ({ LocationMap: () => null }));

const FARM = "at://did:plc:owner1111111111111111111/app.certified.location/farm";
const LAKE = "at://did:plc:owner1111111111111111111/app.certified.location/lake";

it("names the place kept as stored, and starts from it when changing", async () => {
  const onChange = vi.fn();
  const { user } = renderWithQuery(
    <LocationField
      label="Location"
      value={{ kept: { uri: FARM, name: "The farm" } }}
      onChange={onChange}
      saved={[
        { uri: FARM, name: "The farm", point: null },
        { uri: LAKE, name: "The lake", point: null },
      ]}
    />,
  );
  expect(screen.getByText("The farm")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Change" }));
  expect(screen.getByRole("radio", { name: "The farm" })).toBeChecked();
  await user.click(screen.getByRole("radio", { name: "The lake" }));
  await user.click(screen.getByRole("button", { name: "Use this location" }));
  expect(onChange).toHaveBeenCalledExactlyOnceWith({
    kind: "saved",
    uri: LAKE,
    name: "The lake",
    point: null,
  });
});
