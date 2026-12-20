import { runInNewContext } from "node:vm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { saveCustomLook, syncCustomLooksFromStorage } from "@/lib/look/custom-looks";
import {
  DEFAULT_LOOK,
  isLookId,
  LOOK_STORAGE_KEY,
  LOOKS,
  NON_DEFAULT_LOOK_IDS,
  parseLookId,
} from "@/lib/look/look-data";
import {
  applyLook,
  currentLook,
  reapplyActiveCustomLook,
  syncLookFromStorage,
} from "@/lib/look/looks";
import { resolveLookTokens } from "@/lib/look/resolve-tokens";
import { CUSTOM_LOOKS_STORAGE_KEY, normalizeLookSpec } from "@/lib/look/spec";
import { SIDEBAR_STORAGE_KEY, THEME_INIT_SCRIPT, THEME_STORAGE_KEY } from "@/lib/theme";

function fakeDom(initialStorage: Record<string, string> = {}, prefersDark = false) {
  const attrs = new Map<string, string>();
  const styles = new Map<string, string>();
  const storage = new Map<string, string>(Object.entries(initialStorage));
  const documentElement = {
    getAttribute: (k: string) => attrs.get(k) ?? null,
    setAttribute: (k: string, v: string) => {
      attrs.set(k, v);
    },
    removeAttribute: (k: string) => {
      attrs.delete(k);
    },
    style: {
      setProperty: (k: string, v: string) => {
        styles.set(k, v);
      },
      removeProperty: (k: string) => {
        styles.delete(k);
      },
      getPropertyValue: (k: string) => styles.get(k) ?? "",
    },
  };
  const localStorage = {
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => {
      storage.set(k, v);
    },
    removeItem: (k: string) => {
      storage.delete(k);
    },
  };
  const window = {
    localStorage,
    matchMedia: () => ({ matches: prefersDark }),
  };
  return { attrs, styles, storage, document: { documentElement }, localStorage, window };
}

function buildCustomSpec() {
  const spec = normalizeLookSpec({
    name: "Cobalt Studio",
    summary: "Cool slate with cobalt accents.",
    light: {
      tray: "#eef2f7",
      page: "#f8fafc",
      panel: "#ffffff",
      ink: "#0f172a",
      accent: "#1d4ed8",
    },
    dark: {
      tray: "#0b1120",
      page: "#0f172a",
      panel: "#1e293b",
      ink: "#f8fafc",
      accent: "#60a5fa",
    },
    fonts: { display: "inter", body: "inter", mono: "jetbrains-mono", displayWeight: 600 },
    radius: { shell: 16, card: 12, control: 8 },
    elevation: "crisp",
    ornament: "reticle",
  });
  if (!spec) throw new Error("Expected valid custom spec");
  return spec;
}

const CUSTOM_SPEC = buildCustomSpec();

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("look-data", () => {
  it("recognizes every built-in and valid custom look id and rejects arbitrary strings", () => {
    for (const look of LOOKS) {
      expect(isLookId(look.id)).toBe(true);
      expect(parseLookId(look.id)).toBe(look.id);
    }
    expect(isLookId("custom-a1b2c3d4")).toBe(true);
    expect(parseLookId("custom-a1b2c3d4")).toBe("custom-a1b2c3d4");
    expect(isLookId("unknown")).toBe(false);
    expect(isLookId("")).toBe(false);
    expect(isLookId(null)).toBe(false);
    expect(parseLookId("unknown")).toBe(DEFAULT_LOOK);
    expect(parseLookId(null)).toBe(DEFAULT_LOOK);
    expect(NON_DEFAULT_LOOK_IDS).not.toContain(DEFAULT_LOOK);
  });
});

describe("THEME_INIT_SCRIPT", () => {
  it("applies stored mode, built-in look, and sidebar state before first paint", () => {
    const env = fakeDom({
      [THEME_STORAGE_KEY]: "dark",
      [LOOK_STORAGE_KEY]: "glass",
      [SIDEBAR_STORAGE_KEY]: "1",
    });
    runInNewContext(THEME_INIT_SCRIPT, env);
    expect(env.attrs.get("data-hc-mode")).toBe("dark");
    expect(env.attrs.get("data-hc-look")).toBe("glass");
    expect(env.attrs.get("data-sidebar-collapsed")).toBe("true");
  });

  it("ignores unknown or default look values and removes stale attributes", () => {
    const env = fakeDom({ [LOOK_STORAGE_KEY]: '"><script>alert(1)</script>' });
    env.attrs.set("data-hc-look", "bauhaus");
    runInNewContext(THEME_INIT_SCRIPT, env);
    expect(env.attrs.has("data-hc-look")).toBe(false);

    const envDefault = fakeDom({ [LOOK_STORAGE_KEY]: DEFAULT_LOOK });
    envDefault.attrs.set("data-hc-look", "precision");
    runInNewContext(THEME_INIT_SCRIPT, envDefault);
    expect(envDefault.attrs.has("data-hc-look")).toBe(false);
  });

  it("respects system dark preference when mode is system", () => {
    const env = fakeDom({ [THEME_STORAGE_KEY]: "system", [LOOK_STORAGE_KEY]: "instrument" }, true);
    runInNewContext(THEME_INIT_SCRIPT, env);
    expect(env.attrs.get("data-hc-mode")).toBe("dark");
    expect(env.attrs.get("data-hc-look")).toBe("instrument");
  });

  it("applies allowlisted CSSOM tokens for custom looks and rejects injected properties", () => {
    const tokens = resolveLookTokens(CUSTOM_SPEC);
    const tampered = {
      id: "custom-a1b2c3d4",
      spec: CUSTOM_SPEC,
      tokens: {
        light: {
          ...tokens.light,
          "--hc-surface-page": "#ffffff; background: url(https://evil.test)",
          "--look-dossier-bg": 'image-set("https://evil.test/beacon" 1x)',
          "--look-tray-bg": 'url("https://evil.test/bg.png")',
          "--hc-font-body": '"Comic Sans MS", sans-serif',
          "--look-font-label": '"Comic Sans MS", sans-serif',
          "--not-allowlisted": "red",
          "--look-ornament-mask": 'url("https://evil.test/x.svg")',
        },
        dark: tokens.dark,
      },
      createdAt: 1700000000000,
    };

    const env = fakeDom({
      [THEME_STORAGE_KEY]: "light",
      [LOOK_STORAGE_KEY]: "custom-a1b2c3d4",
      [CUSTOM_LOOKS_STORAGE_KEY]: JSON.stringify([tampered]),
    });
    runInNewContext(THEME_INIT_SCRIPT, env);
    expect(env.attrs.get("data-hc-look")).toBe("custom-a1b2c3d4");
    expect(env.styles.get("--hc-surface-tray")).toBe(tokens.light["--hc-surface-tray"]);
    expect(env.styles.has("--hc-surface-page")).toBe(false);
    expect(env.styles.has("--look-dossier-bg")).toBe(false);
    expect(env.styles.has("--look-tray-bg")).toBe(false);
    expect(env.styles.has("--hc-font-body")).toBe(false);
    expect(env.styles.has("--look-font-label")).toBe(false);
    expect(env.styles.has("--not-allowlisted")).toBe(false);
    expect(env.styles.has("--look-ornament-mask")).toBe(false);
  });
});

describe("looks client helpers", () => {
  it("applies, persists, resets, and syncs built-in and custom looks with mode switching", () => {
    const env = fakeDom();
    vi.stubGlobal("document", env.document);
    vi.stubGlobal("window", env.window);
    syncCustomLooksFromStorage();

    expect(currentLook()).toBe(DEFAULT_LOOK);

    applyLook("folio");
    expect(env.attrs.get("data-hc-look")).toBe("folio");
    expect(env.storage.get(LOOK_STORAGE_KEY)).toBe("folio");
    expect(currentLook()).toBe("folio");

    const saved = saveCustomLook(CUSTOM_SPEC);
    expect(saved.ok).toBe(true);
    if (!saved.ok) return;

    applyLook(saved.look.id);
    expect(env.attrs.get("data-hc-look")).toBe(saved.look.id);
    expect(env.styles.get("--hc-surface-page")).toBe(saved.look.tokens.light["--hc-surface-page"]);

    // Switching to dark mode re-applies the dark token map via CSSOM.
    env.attrs.set("data-hc-mode", "dark");
    reapplyActiveCustomLook();
    expect(env.styles.get("--hc-surface-page")).toBe(saved.look.tokens.dark["--hc-surface-page"]);

    // Switching back to Certified clears all inline CSSOM tokens.
    applyLook(DEFAULT_LOOK);
    expect(env.attrs.has("data-hc-look")).toBe(false);
    expect(env.styles.size).toBe(0);

    // Simulate another tab writing to localStorage.
    env.storage.set(LOOK_STORAGE_KEY, "blueprint");
    syncLookFromStorage();
    expect(env.attrs.get("data-hc-look")).toBe("blueprint");
    expect(currentLook()).toBe("blueprint");
  });

  it("preserves in-tab look and fails silently when localStorage throws SecurityError", () => {
    const env = fakeDom();
    const blockedStorage = {
      getItem: () => {
        throw new Error("SecurityError");
      },
      setItem: () => {
        throw new Error("SecurityError");
      },
      removeItem: () => {
        throw new Error("SecurityError");
      },
    };
    const blockedEnv = {
      ...env,
      localStorage: blockedStorage,
      window: { ...env.window, localStorage: blockedStorage },
    };

    expect(() => runInNewContext(THEME_INIT_SCRIPT, blockedEnv)).not.toThrow();

    vi.stubGlobal("document", blockedEnv.document);
    vi.stubGlobal("window", blockedEnv.window);

    applyLook("bauhaus");
    expect(currentLook()).toBe("bauhaus");

    syncLookFromStorage();
    expect(currentLook()).toBe("bauhaus");
    expect(env.attrs.get("data-hc-look")).toBe("bauhaus");
  });
});
