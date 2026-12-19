"use client";

import { ThemeToggle } from "@hypercerts-org/ui-react";
import { useEffect, useSyncExternalStore } from "react";
import { LOOK_STORAGE_KEY } from "@/lib/look/look-data";
import { reapplyActiveCustomLook, syncLookFromStorage } from "@/lib/look/looks";
import { CUSTOM_LOOKS_STORAGE_KEY } from "@/lib/look/spec";
import { parseThemeMode, THEME_STORAGE_KEY, type ThemeMode } from "@/lib/theme";

const modeListeners = new Set<() => void>();
let tabMode: ThemeMode | null = null;

function notifyModeListeners() {
  for (const listener of modeListeners) listener();
}

function applyThemeMode(mode: ThemeMode) {
  const dark =
    mode === "dark" ||
    (mode === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  if (dark) document.documentElement.setAttribute("data-hc-mode", "dark");
  else document.documentElement.removeAttribute("data-hc-mode");
  reapplyActiveCustomLook();
}

function readStoredMode(): ThemeMode | null {
  try {
    return parseThemeMode(window.localStorage.getItem(THEME_STORAGE_KEY));
  } catch {
    return null;
  }
}

function getModeSnapshot(): ThemeMode {
  if (typeof window === "undefined") return "light";
  if (tabMode !== null) return tabMode;
  const stored = readStoredMode();
  if (stored !== null) {
    tabMode = stored;
    return stored;
  }
  return document.documentElement.getAttribute("data-hc-mode") === "dark" ? "dark" : "light";
}

function subscribeMode(callback: () => void): () => void {
  modeListeners.add(callback);
  return () => {
    modeListeners.delete(callback);
  };
}

const getServerModeSnapshot = (): ThemeMode => "light";

/** Keeps `data-hc-mode` and `data-hc-look` in sync with OS changes and other tabs. */
export function ThemeSync() {
  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const syncFromStorage = () => {
      const stored = readStoredMode();
      if (stored !== null) {
        tabMode = stored;
        applyThemeMode(stored);
        notifyModeListeners();
      } else if (tabMode !== null) {
        applyThemeMode(tabMode);
      }
    };
    const onMediaChange = () => {
      const active = tabMode ?? readStoredMode();
      if (active !== null) applyThemeMode(active);
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === THEME_STORAGE_KEY) syncFromStorage();
      if (
        event.key === null ||
        event.key === LOOK_STORAGE_KEY ||
        event.key === CUSTOM_LOOKS_STORAGE_KEY
      ) {
        syncLookFromStorage();
      }
    };
    if (tabMode === null) syncFromStorage();
    else applyThemeMode(tabMode);
    syncLookFromStorage();
    media.addEventListener("change", onMediaChange);
    window.addEventListener("storage", onStorage);
    return () => {
      media.removeEventListener("change", onMediaChange);
      window.removeEventListener("storage", onStorage);
    };
  }, []);
  return null;
}

/** Light / dark / system radio group using the Hypercerts UI toolkit's ThemeToggle. */
export function ThemeModeControl() {
  const mode = useSyncExternalStore(subscribeMode, getModeSnapshot, getServerModeSnapshot);

  const handleChange = (next: ThemeMode) => {
    tabMode = next;
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // Storage blocked; still apply for this tab.
    }
    applyThemeMode(next);
    notifyModeListeners();
  };

  return <ThemeToggle value={mode} onChange={handleChange} supportsDark />;
}
