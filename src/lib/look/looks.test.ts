import { runInNewContext } from "node:vm";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_LOOK,
  isLookId,
  LOOK_STORAGE_KEY,
  LOOKS,
  NON_DEFAULT_LOOK_IDS,
  parseLookId,
} from "@/lib/look/look-data";
import { applyLook, currentLook, syncLookFromStorage } from "@/lib/look/looks";
import { SIDEBAR_STORAGE_KEY, THEME_INIT_SCRIPT, THEME_STORAGE_KEY } from "@/lib/look/theme";

function fakeDom(initialStorage: Record<string, string> = {}, prefersDark = false) {
  const attrs = new Map<string, string>();
  const storage = new Map<string, string>(Object.entries(initialStorage));
  const documentElement = {
    getAttribute: (k: string) => attrs.get(k) ?? null,
    setAttribute: (k: string, v: string) => {
      attrs.set(k, v);
    },
    removeAttribute: (k: string) => {
      attrs.delete(k);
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
  return { attrs, storage, document: { documentElement }, localStorage, window };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("look-data", () => {
  it("recognizes every built-in look id and rejects arbitrary strings", () => {
    for (const look of LOOKS) {
      expect(isLookId(look.id)).toBe(true);
      expect(parseLookId(look.id)).toBe(look.id);
    }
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
});

describe("looks client helpers", () => {
  it("applies, persists, resets, and syncs looks from storage", () => {
    const env = fakeDom();
    vi.stubGlobal("document", env.document);
    vi.stubGlobal("window", env.window);

    expect(currentLook()).toBe(DEFAULT_LOOK);

    applyLook("folio");
    expect(env.attrs.get("data-hc-look")).toBe("folio");
    expect(env.storage.get(LOOK_STORAGE_KEY)).toBe("folio");
    expect(currentLook()).toBe("folio");

    applyLook(DEFAULT_LOOK);
    expect(env.attrs.has("data-hc-look")).toBe(false);
    expect(env.storage.has(LOOK_STORAGE_KEY)).toBe(false);
    expect(currentLook()).toBe(DEFAULT_LOOK);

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

    // Before-paint bootstrap script fails silently without throwing.
    expect(() => runInNewContext(THEME_INIT_SCRIPT, blockedEnv)).not.toThrow();

    vi.stubGlobal("document", blockedEnv.document);
    vi.stubGlobal("window", blockedEnv.window);

    applyLook("bauhaus");
    expect(currentLook()).toBe("bauhaus");

    // Syncing from blocked storage must not reset the active in-tab look.
    syncLookFromStorage();
    expect(currentLook()).toBe("bauhaus");
    expect(env.attrs.get("data-hc-look")).toBe("bauhaus");
  });
});
