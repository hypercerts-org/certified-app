import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_LOOK, LOOK_STORAGE_KEY } from "@/lib/look/look-data";
import { getCurrentLook, syncLookFromStorage, useIsDarkMode, useLook } from "@/lib/look/looks";
import { SIDEBAR_STORAGE_KEY, THEME_INIT_SCRIPT, THEME_STORAGE_KEY } from "@/lib/look/theme";

function runThemeInitScript() {
  // Evaluate the inline `<head>` bootstrap snippet against happy-dom's real
  // `window`, `document`, and `localStorage` globals.
  (new Function(THEME_INIT_SCRIPT) as () => void)();
}

function stubMatchMedia(prefersDark: boolean) {
  vi.stubGlobal(
    "matchMedia",
    vi.fn((query: string) => ({
      matches: query === "(prefers-color-scheme: dark)" && prefersDark,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(() => false),
    })),
  );
}

function LookHarness() {
  const [look, setLook] = useLook();
  return (
    <div>
      <p>look: {look}</p>
      <button type="button" onClick={() => setLook("bauhaus")}>
        Bauhaus
      </button>
      <button type="button" onClick={() => setLook(DEFAULT_LOOK)}>
        Default
      </button>
    </div>
  );
}

function DarkModeHarness() {
  const dark = useIsDarkMode();
  return <p>mode: {dark ? "dark" : "light"}</p>;
}

describe("looks DOM and storage behavior", () => {
  it("falls back to the default look when data-hc-look contains an unknown value", () => {
    document.documentElement.setAttribute("data-hc-look", "not-a-look");
    expect(getCurrentLook()).toBe(DEFAULT_LOOK);
  });

  it("syncs cross-tab localStorage updates to documentElement and useLook subscribers", async () => {
    const user = userEvent.setup();
    render(<LookHarness />);

    expect(screen.getByText(`look: ${DEFAULT_LOOK}`)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Bauhaus" }));
    expect(screen.getByText("look: bauhaus")).toBeInTheDocument();
    expect(document.documentElement.getAttribute("data-hc-look")).toBe("bauhaus");

    window.localStorage.setItem(LOOK_STORAGE_KEY, "folio");
    act(() => {
      syncLookFromStorage();
    });
    expect(screen.getByText("look: folio")).toBeInTheDocument();
    expect(document.documentElement.getAttribute("data-hc-look")).toBe("folio");

    window.localStorage.setItem(LOOK_STORAGE_KEY, "unknown-look");
    act(() => {
      syncLookFromStorage();
    });
    expect(screen.getByText(`look: ${DEFAULT_LOOK}`)).toBeInTheDocument();
    expect(document.documentElement.getAttribute("data-hc-look")).toBeNull();
  });

  it("tracks data-hc-mode mutations via useIsDarkMode", async () => {
    render(<DarkModeHarness />);
    expect(screen.getByText("mode: light")).toBeInTheDocument();

    document.documentElement.setAttribute("data-hc-mode", "dark");
    expect(await screen.findByText("mode: dark")).toBeInTheDocument();

    document.documentElement.removeAttribute("data-hc-mode");
    expect(await screen.findByText("mode: light")).toBeInTheDocument();
  });
});

describe("THEME_INIT_SCRIPT", () => {
  it("applies dark mode, valid non-default look, and collapsed sidebar before first paint", () => {
    stubMatchMedia(false);
    window.localStorage.setItem(THEME_STORAGE_KEY, "dark");
    window.localStorage.setItem(LOOK_STORAGE_KEY, "washi");
    window.localStorage.setItem(SIDEBAR_STORAGE_KEY, "1");

    runThemeInitScript();

    expect(document.documentElement.getAttribute("data-hc-mode")).toBe("dark");
    expect(document.documentElement.getAttribute("data-hc-look")).toBe("washi");
    expect(document.documentElement.getAttribute("data-sidebar-collapsed")).toBe("true");
  });

  it("follows system dark preference only when stored mode is system", () => {
    window.localStorage.setItem(THEME_STORAGE_KEY, "system");
    stubMatchMedia(true);
    runThemeInitScript();
    expect(document.documentElement.getAttribute("data-hc-mode")).toBe("dark");

    stubMatchMedia(false);
    runThemeInitScript();
    expect(document.documentElement.getAttribute("data-hc-mode")).toBeNull();

    // Explicit light mode ignores dark OS preference and removes any prior dark attribute.
    document.documentElement.setAttribute("data-hc-mode", "dark");
    window.localStorage.setItem(THEME_STORAGE_KEY, "light");
    stubMatchMedia(true);
    runThemeInitScript();
    expect(document.documentElement.getAttribute("data-hc-mode")).toBeNull();
  });

  it("ignores default or untrusted look values and leaves sidebar expanded unless set to 1", () => {
    stubMatchMedia(false);
    document.documentElement.setAttribute("data-hc-look", "folio");

    window.localStorage.setItem(LOOK_STORAGE_KEY, DEFAULT_LOOK);
    runThemeInitScript();
    expect(document.documentElement.getAttribute("data-hc-look")).toBeNull();

    document.documentElement.setAttribute("data-hc-look", "folio");
    window.localStorage.setItem(LOOK_STORAGE_KEY, '"><script>alert(1)</script>');
    window.localStorage.setItem(SIDEBAR_STORAGE_KEY, "0");
    runThemeInitScript();
    expect(document.documentElement.getAttribute("data-hc-look")).toBeNull();
    expect(document.documentElement.getAttribute("data-sidebar-collapsed")).toBeNull();
  });

  it("does not throw when localStorage raises SecurityError", () => {
    const securityError = () => {
      throw new DOMException("Storage access denied", "SecurityError");
    };
    vi.stubGlobal("localStorage", {
      length: 0,
      clear: securityError,
      key: securityError,
      getItem: securityError,
      setItem: securityError,
      removeItem: securityError,
    });

    expect(() => runThemeInitScript()).not.toThrow();
    expect(document.documentElement.getAttribute("data-hc-mode")).toBeNull();
    expect(document.documentElement.getAttribute("data-hc-look")).toBeNull();
  });
});
