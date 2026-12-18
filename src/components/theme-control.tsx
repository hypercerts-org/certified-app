"use client";

import { ThemeToggle } from "@hypercerts-org/ui-react";
import { useEffect, useSyncExternalStore } from "react";
import { LOOK_STORAGE_KEY } from "@/lib/look/look-data";
import { syncLookFromStorage } from "@/lib/look/looks";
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
  const stored = readStoredMode();
  if (stored !== null) return stored;
  if (tabMode !== null) return tabMode;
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
    const syncMode = () => {
      const mode = readStoredMode() ?? tabMode;
      if (mode !== null) {
        tabMode = mode;
        applyThemeMode(mode);
        notifyModeListeners();
      }
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === THEME_STORAGE_KEY) syncMode();
      if (event.key === null || event.key === LOOK_STORAGE_KEY) syncLookFromStorage();
    };
    syncMode();
    syncLookFromStorage();
    media.addEventListener("change", syncMode);
    window.addEventListener("storage", onStorage);
    return () => {
      media.removeEventListener("change", syncMode);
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
