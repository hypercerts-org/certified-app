import { renderWithQuery } from "@test/render";
import { screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MobileSearchButton } from "./site-search";

const mockPush = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush }),
  usePathname: () => "/explore",
}));

beforeEach(() => {
  mockPush.mockReset();
});

describe("MobileSearchButton", () => {
  it("navigates directly to a pasted handle or to Explore for free-text queries", async () => {
    const { user } = renderWithQuery(<MobileSearchButton />);

    await user.click(screen.getByRole("button", { name: "Search Certified" }));
    const dialog = screen.getByRole("dialog", { name: "Search Certified" });
    const input = within(dialog).getByRole("combobox", { name: "Search Certified" });

    await user.type(input, "@alice.example{Enter}");
    expect(mockPush).toHaveBeenCalledWith("/alice.example");
    expect(screen.queryByRole("dialog", { name: "Search Certified" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Search Certified" }));
    const dialog2 = screen.getByRole("dialog", { name: "Search Certified" });
    const input2 = within(dialog2).getByRole("combobox", { name: "Search Certified" });

    await user.type(input2, "watershed restoration{Enter}");
    expect(mockPush).toHaveBeenCalledWith("/explore?q=watershed%20restoration");
  });
});
