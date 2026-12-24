"use client";

import { useCallback, useSyncExternalStore } from "react";
import { findCustomLook, syncCustomLooksFromStorage } from "./custom-looks";
import { DEFAULT_LOOK, isLookId, LOOK_STORAGE_KEY, type LookId, parseLookId } from "./look-data";
import { isCustomLookId } from "./spec";
import { CUSTOM_TOKEN_ALLOWLIST, isSafeTokenValue, type ResolvedLookTokens } from "./token-guard";

const lookListeners = new Set<() => void>();
let lookRevision = 0;

function notifyLookListeners() {
  for (const listener of lookListeners) listener();
}

function clearCustomLookTokens(root: HTMLElement) {
  if (!root.style) return;
  for (const key of CUSTOM_TOKEN_ALLOWLIST) {
    root.style.removeProperty(key);
  }
}

function applyCustomLookTokens(root: HTMLElement, tokens: ResolvedLookTokens, dark: boolean) {
  if (!root.style) return;
  const bag = dark ? tokens.dark : tokens.light;
  for (const key of CUSTOM_TOKEN_ALLOWLIST) {
    const value = bag[key];
    if (isSafeTokenValue(key, value)) {
      root.style.setProperty(key, value);
    } else {
      root.style.removeProperty(key);
    }
  }
  lookRevision++;
  root.setAttribute("data-hc-look-rev", String(lookRevision));
}

function setDocumentLook(id: LookId): LookId {
  if (typeof document === "undefined") return id;
  const root = document.documentElement;
  if (isCustomLookId(id)) {
    const custom = findCustomLook(id);
    if (!custom) {
      clearCustomLookTokens(root);
      root.removeAttribute("data-hc-look");
      root.removeAttribute("data-hc-look-rev");
      return DEFAULT_LOOK;
    }
    const dark = root.getAttribute("data-hc-mode") === "dark";
    applyCustomLookTokens(root, custom.tokens, dark);
    root.setAttribute("data-hc-look", id);
    return id;
  }

  clearCustomLookTokens(root);
  root.removeAttribute("data-hc-look-rev");
  if (id === DEFAULT_LOOK) root.removeAttribute("data-hc-look");
  else root.setAttribute("data-hc-look", id);
  return id;
}

/** Re-apply the active custom look's light or dark tokens after a mode change or refinement. */
export function reapplyActiveCustomLook() {
  if (typeof document === "undefined") return;
  const active = currentLook();
  if (!isCustomLookId(active)) return;
  const applied = setDocumentLook(active);
  if (applied !== active) {
    try {
      window.localStorage.removeItem(LOOK_STORAGE_KEY);
    } catch {
      // Storage blocked.
    }
    notifyLookListeners();
  }
}

/** Returns `null` when `localStorage` is blocked so in-tab looks are preserved. */
function readStoredLook(): LookId | null {
  try {
    return parseLookId(window.localStorage.getItem(LOOK_STORAGE_KEY));
  } catch {
    return null;
  }
}

/** Sync `data-hc-look` and custom looks from `localStorage` (called by `ThemeSync`). */
export function syncLookFromStorage() {
  syncCustomLooksFromStorage();
  const stored = readStoredLook();
  if (stored === null) return;
  const prev = currentLook();
  const applied = setDocumentLook(stored);
  if (applied !== prev) {
    notifyLookListeners();
  }
}

function subscribeLook(listener: () => void) {
  lookListeners.add(listener);
  return () => {
    lookListeners.delete(listener);
  };
}

/** The active look currently applied to `<html>` (source of truth in the browser). */
export function currentLook(): LookId {
  if (typeof document === "undefined") return DEFAULT_LOOK;
  const raw = document.documentElement.getAttribute("data-hc-look");
  return isLookId(raw) ? raw : DEFAULT_LOOK;
}

/** Apply a built-in or custom look to the document and persist it in this browser. */
export function applyLook(id: LookId) {
  const applied = setDocumentLook(id);
  try {
    if (applied === DEFAULT_LOOK) window.localStorage.removeItem(LOOK_STORAGE_KEY);
    else window.localStorage.setItem(LOOK_STORAGE_KEY, applied);
  } catch {
    // Storage blocked; style still applies for this tab.
  }
  notifyLookListeners();
}

/** Current look and setter, synced across tabs via `ThemeSync`. */
export function useLook(): [LookId, (id: LookId) => void] {
  const look = useSyncExternalStore(subscribeLook, currentLook, () => DEFAULT_LOOK);
  const set = useCallback((id: LookId) => applyLook(id), []);
  return [look, set];
}

function readDarkMode(): boolean {
  if (typeof document === "undefined") return false;
  return document.documentElement.getAttribute("data-hc-mode") === "dark";
}

function subscribeDarkMode(listener: () => void) {
  if (typeof document === "undefined" || typeof MutationObserver === "undefined") {
    return () => {};
  }
  const observer = new MutationObserver(listener);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-hc-mode"],
  });
  return () => observer.disconnect();
}

/** Whether `data-hc-mode="dark"` is active on `<html>`, for scoped previews. */
export function useIsDarkMode(): boolean {
  return useSyncExternalStore(subscribeDarkMode, readDarkMode, () => false);
}
