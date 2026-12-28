import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LOOK_STORAGE_KEY } from "@/lib/look/look-data";
import { THEME_STORAGE_KEY } from "@/lib/look/theme";
import { ThemeModeControl, ThemeSync } from "./theme-control";

function stubColorScheme(initialDark: boolean) {
  let matches = initialDark;
  const listeners = new Set<() => void>();

  vi.stubGlobal(
    "matchMedia",
    vi.fn((query: string) => ({
      matches: query === "(prefers-color-scheme: dark)" ? matches : false,
      media: query,
      onchange: null,
      addEventListener: (_event: string, listener: () => void) => {
        listeners.add(listener);
      },
      removeEventListener: (_event: string, listener: () => void) => {
        listeners.delete(listener);
      },
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: () => true,
    })),
  );

  return {
    setDark(next: boolean) {
      matches = next;
      for (const listener of listeners) listener();
    },
  };
}

afterEach(async () => {
  // Unmount the test's tree before rendering a clean control to reset
  // module-scoped `tabMode` back to "light" under `isolate: false`.
  cleanup();
  vi.restoreAllMocks();
  stubColorScheme(false);
  const { getByRole, unmount } = render(<ThemeModeControl />);
  const light = getByRole("radio", { name: "Light" });
  if (light.getAttribute("aria-checked") !== "true") {
    await userEvent.setup().click(light);
  }
  unmount();
});

describe("ThemeModeControl and ThemeSync", () => {
  it("toggles between Light, Dark, and System, updating data-hc-mode and localStorage", async () => {
    const user = userEvent.setup();
    stubColorScheme(true);

    render(<ThemeModeControl />);

    const light = screen.getByRole("radio", { name: "Light" });
    const dark = screen.getByRole("radio", { name: "Dark" });
    const system = screen.getByRole("radio", { name: "System" });

    expect(light).toHaveAttribute("aria-checked", "true");
    expect(document.documentElement.getAttribute("data-hc-mode")).toBeNull();

    await user.click(dark);
    expect(dark).toHaveAttribute("aria-checked", "true");
    expect(document.documentElement.getAttribute("data-hc-mode")).toBe("dark");
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark");

    await user.click(light);
    expect(light).toHaveAttribute("aria-checked", "true");
    expect(document.documentElement.getAttribute("data-hc-mode")).toBeNull();
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe("light");

    // With OS preferring dark, selecting System activates dark mode on <html>.
    await user.click(system);
    expect(system).toHaveAttribute("aria-checked", "true");
    expect(document.documentElement.getAttribute("data-hc-mode")).toBe("dark");
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe("system");
  });

  it("tracks OS color scheme changes in System mode and cross-tab storage events via ThemeSync", async () => {
    const user = userEvent.setup();
    const scheme = stubColorScheme(false);

    render(
      <>
        <ThemeSync />
        <ThemeModeControl />
      </>,
    );

    await user.click(screen.getByRole("radio", { name: "System" }));
    expect(document.documentElement.getAttribute("data-hc-mode")).toBeNull();

    // OS flips to dark -> ThemeSync applies dark mode.
    act(() => {
      scheme.setDark(true);
    });
    expect(document.documentElement.getAttribute("data-hc-mode")).toBe("dark");

    // OS flips back to light -> ThemeSync removes dark mode.
    act(() => {
      scheme.setDark(false);
    });
    expect(document.documentElement.getAttribute("data-hc-mode")).toBeNull();

    // Another tab changes both theme mode and visual look in localStorage.
    window.localStorage.setItem(THEME_STORAGE_KEY, "dark");
    window.localStorage.setItem(LOOK_STORAGE_KEY, "folio");
    act(() => {
      window.dispatchEvent(new StorageEvent("storage", { key: THEME_STORAGE_KEY }));
      window.dispatchEvent(new StorageEvent("storage", { key: LOOK_STORAGE_KEY }));
    });

    expect(screen.getByRole("radio", { name: "Dark" })).toHaveAttribute("aria-checked", "true");
    expect(document.documentElement.getAttribute("data-hc-mode")).toBe("dark");
    expect(document.documentElement.getAttribute("data-hc-look")).toBe("folio");
  });

  it("still applies theme changes in-tab when localStorage throws", async () => {
    const user = userEvent.setup();
    stubColorScheme(false);
    const storageError = () => {
      throw new Error("QuotaExceededError");
    };
    vi.stubGlobal("localStorage", {
      length: 0,
      clear: storageError,
      key: () => null,
      getItem: () => null,
      setItem: storageError,
      removeItem: storageError,
    });

    render(<ThemeModeControl />);

    await user.click(screen.getByRole("radio", { name: "Dark" }));

    expect(screen.getByRole("radio", { name: "Dark" })).toHaveAttribute("aria-checked", "true");
    expect(document.documentElement.getAttribute("data-hc-mode")).toBe("dark");
  });
});
