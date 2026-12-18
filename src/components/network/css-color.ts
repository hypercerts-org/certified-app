"use client";

import { useSyncExternalStore } from "react";

/** Reads a CSS custom property color from a mounted element with a hex fallback. */
export function readCssColor(el: HTMLElement, varName: string, fallback: string): string {
  const value = getComputedStyle(el).getPropertyValue(varName).trim();
  return value || fallback;
}

function subscribeDarkMode(onChange: () => void): () => void {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-hc-mode"],
  });
  return () => observer.disconnect();
}

/** Reactive subscription to `<html data-hc-mode="dark">` for canvas/WebGL renderers. */
export function useIsDarkMode(): boolean {
  return useSyncExternalStore(
    subscribeDarkMode,
    () => document.documentElement.getAttribute("data-hc-mode") === "dark",
    () => false,
  );
}
