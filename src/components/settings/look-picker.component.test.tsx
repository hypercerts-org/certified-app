import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { LOOK_STORAGE_KEY } from "@/lib/look/look-data";
import { LookPicker } from "./look-picker";

describe("LookPicker", () => {
  it("updates documentElement data-hc-look and persists to localStorage when switching looks", async () => {
    const user = userEvent.setup();
    render(<LookPicker />);

    await user.click(screen.getByRole("radio", { name: "Folio" }));

    expect(screen.getByRole("radio", { name: "Folio" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "Certified" })).not.toBeChecked();
    expect(document.documentElement.getAttribute("data-hc-look")).toBe("folio");
    expect(window.localStorage.getItem(LOOK_STORAGE_KEY)).toBe("folio");

    await user.click(screen.getByRole("radio", { name: "Blueprint" }));

    expect(screen.getByRole("radio", { name: "Blueprint" })).toBeChecked();
    expect(document.documentElement.getAttribute("data-hc-look")).toBe("blueprint");
    expect(window.localStorage.getItem(LOOK_STORAGE_KEY)).toBe("blueprint");
  });

  it("clears data-hc-look and removes the storage entry when switching back to Certified", async () => {
    const user = userEvent.setup();
    document.documentElement.setAttribute("data-hc-look", "bauhaus");
    window.localStorage.setItem(LOOK_STORAGE_KEY, "bauhaus");

    render(<LookPicker />);
    expect(screen.getByRole("radio", { name: "Bauhaus" })).toBeChecked();

    await user.click(screen.getByRole("radio", { name: "Certified" }));

    expect(screen.getByRole("radio", { name: "Certified" })).toBeChecked();
    expect(document.documentElement.getAttribute("data-hc-look")).toBeNull();
    expect(window.localStorage.getItem(LOOK_STORAGE_KEY)).toBeNull();
  });
});
