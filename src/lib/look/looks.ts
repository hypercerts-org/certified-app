"use client";

// Applies and remembers the visual style ("look") chosen in this browser.

import { useCallback, useSyncExternalStore } from "react";
import { DEFAULT_LOOK, isLookId, LOOK_STORAGE_KEY, type LookId, parseLookId } from "./look-data";

const lookListeners = new Set<() => void>();

function notifyLookListeners() {
  for (const listener of lookListeners) listener();
}

function setDocumentLook(id: LookId) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  if (id === DEFAULT_LOOK) root.removeAttribute("data-hc-look");
  else root.setAttribute("data-hc-look", id);
}

/** Returns `null` when `localStorage` is blocked so in-tab looks are preserved. */
function readStoredLook(): LookId | null {
  try {
    return parseLookId(window.localStorage.getItem(LOOK_STORAGE_KEY));
  } catch {
    return null;
  }
}

/** Sync `data-hc-look` from `localStorage` (called by `ThemeSync` on cross-tab changes). */
export function syncLookFromStorage() {
  const stored = readStoredLook();
  if (stored === null || stored === getCurrentLook()) return;
  setDocumentLook(stored);
  notifyLookListeners();
}

function subscribeToLook(listener: () => void) {
  lookListeners.add(listener);
  return () => {
    lookListeners.delete(listener);
  };
}

/** The active look currently applied to `<html>` (source of truth in the browser). */
export function getCurrentLook(): LookId {
  if (typeof document === "undefined") return DEFAULT_LOOK;
  const raw = document.documentElement.getAttribute("data-hc-look");
  return isLookId(raw) ? raw : DEFAULT_LOOK;
}

/** Apply a built-in look to the document and persist it in this browser. */
function applyLook(id: LookId) {
  setDocumentLook(id);
  try {
    if (id === DEFAULT_LOOK) window.localStorage.removeItem(LOOK_STORAGE_KEY);
    else window.localStorage.setItem(LOOK_STORAGE_KEY, id);
  } catch {
    // Storage blocked; style still applies for this tab.
  }
  notifyLookListeners();
}

/** Current look and setter, synced across tabs via `ThemeSync`. */
export function useLook(): [LookId, (id: LookId) => void] {
  const look = useSyncExternalStore(subscribeToLook, getCurrentLook, () => DEFAULT_LOOK);
  const set = useCallback((id: LookId) => applyLook(id), []);
  return [look, set];
}

function isDarkMode(): boolean {
  if (typeof document === "undefined") return false;
  return document.documentElement.getAttribute("data-hc-mode") === "dark";
}

function subscribeToDarkMode(listener: () => void) {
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
  return useSyncExternalStore(subscribeToDarkMode, isDarkMode, () => false);
}
