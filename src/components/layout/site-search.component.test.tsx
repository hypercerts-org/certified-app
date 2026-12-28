import { useFixedClock } from "@test/clock";
import { renderWithQuery } from "@test/render";
import { act, fireEvent, screen, within } from "@testing-library/react";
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
  it("preserves prior focus target when Cmd/Ctrl+K is pressed while the search dialog is already open", async () => {
    const clock = useFixedClock();
    renderWithQuery(
      <div>
        <button type="button">Before search</button>
        <MobileSearchButton />
      </div>,
    );

    const beforeButton = screen.getByRole("button", { name: "Before search" });
    const trigger = screen.getByRole("button", { name: "Search Certified" });
    // In happy-dom offsetParent defaults to null; mark the trigger as visible on screen.
    Object.defineProperty(trigger, "offsetParent", {
      value: document.body,
      configurable: true,
    });

    beforeButton.focus();
    expect(beforeButton).toHaveFocus();

    // First Cmd+K opens the search dialog and moves focus into the search combobox.
    fireEvent.keyDown(window, { key: "k", metaKey: true });
    const dialog = screen.getByRole("dialog", { name: "Search Certified" });
    const searchInput = within(dialog).getByRole("combobox", { name: "Search Certified" });
    expect(searchInput).toHaveFocus();

    // Pressing Cmd+K again while already open must NOT clobber previousFocusRef with searchInput.
    fireEvent.keyDown(window, { key: "k", metaKey: true });
    expect(screen.getByRole("dialog", { name: "Search Certified" })).toBeInTheDocument();
    expect(searchInput).toHaveFocus();

    // Closing the dialog restores focus to the element focused before the dialog opened.
    fireEvent.keyDown(document, { key: "Escape" });
    await act(async () => {
      await clock.advance(50);
    });

    expect(screen.queryByRole("dialog", { name: "Search Certified" })).not.toBeInTheDocument();
    expect(beforeButton).toHaveFocus();
  });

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
