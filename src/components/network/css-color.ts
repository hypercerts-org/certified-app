"use client";

import { useSyncExternalStore } from "react";

/** Reads a CSS custom property color from a mounted element with a hex fallback. */
export function readCssColor(el: HTMLElement, varName: string, fallback: string): string {
  const value = getComputedStyle(el).getPropertyValue(varName).trim();
  return value || fallback;
}

function subscribeThemeAttrs(onChange: () => void): () => void {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-hc-mode", "data-hc-theme", "data-hc-look"],
  });
  return () => observer.disconnect();
}

function readThemeKey(): string {
  const root = document.documentElement;
  const mode = root.getAttribute("data-hc-mode") ?? "light";
  const look = root.getAttribute("data-hc-look") ?? "certified";
  return `${mode}:${look}`;
}

/** Reactive subscription to `<html data-hc-mode / data-hc-look>` for WebGL map styling. */
export function useMapThemeKey(): string {
  return useSyncExternalStore(subscribeThemeAttrs, readThemeKey, () => "light:certified");
}
