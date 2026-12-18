"use client";

// Shared fullscreen overlay & responsive phone-viewport hooks for network explorers
// (/graph, /funding): syncs native Fullscreen API with a fixed 100dvh overlay fallback
// (used on phones for iOS Safari keyboard reliability), locks background scroll, keeps
// site chrome inert, handles Escape, and exits cleanly on Next.js <Activity> hide.

import {
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useState,
  useSyncExternalStore,
} from "react";

const useIsomorphicLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

const SITE_CHROME_SELECTOR =
  ".site-header, .app-sidebar, .sidebar-toggle-rail, .site-footer, .bottom-nav-wrap";

// Covers portrait phones (< 48rem) and short landscape touch phones (e.g. 852×393)
// so rotating a phone in fullscreen keeps the mobile HUD instead of crushing desktop split view.
const PHONE_MEDIA_QUERY = "(max-width: 47.999rem), (max-height: 31.25rem) and (pointer: coarse)";

function subscribePhoneMedia(onChange: () => void): () => void {
  const mql = window.matchMedia(PHONE_MEDIA_QUERY);
  mql.addEventListener("change", onChange);
  return () => mql.removeEventListener("change", onChange);
}

/** Matches portrait phones (< 48rem) and short landscape touch phones. */
export function useIsPhoneViewport(): boolean {
  return useSyncExternalStore(
    subscribePhoneMedia,
    () => window.matchMedia(PHONE_MEDIA_QUERY).matches,
    () => false,
  );
}

export function useFullscreenOverlay(options: {
  containerRef: RefObject<HTMLDivElement | null>;
  triggerRef?: RefObject<HTMLButtonElement | null>;
  isPhone: boolean;
  /** Disable document-level Escape exit (e.g. while a child popover or mobile sheet handles Escape). */
  suspendEscape?: boolean;
  onBeforeToggle?: () => void;
  onCleanup?: () => void;
}) {
  const { containerRef, triggerRef, isPhone, suspendEscape, onBeforeToggle, onCleanup } = options;
  const [fullscreen, setFullscreen] = useState(false);
  const isMobileFullscreen = fullscreen && isPhone;

  useEffect(() => {
    const onFsChange = () => {
      const target = containerRef.current;
      setFullscreen(Boolean(target && document.fullscreenElement === target));
    };
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, [containerRef]);

  useIsomorphicLayoutEffect(() => {
    return () => {
      const target = containerRef.current;
      if (target && document.fullscreenElement === target) {
        void document.exitFullscreen().catch(() => {});
      }
      setFullscreen(false);
      onCleanup?.();
    };
  }, [containerRef, onCleanup]);

  useEffect(() => {
    if (!fullscreen || document.fullscreenElement === containerRef.current) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const landmarks = Array.from(document.querySelectorAll<HTMLElement>(SITE_CHROME_SELECTOR));
    const prevInert = landmarks.map((el) => el.inert);
    for (const el of landmarks) el.inert = true;
    return () => {
      document.body.style.overflow = prevOverflow;
      landmarks.forEach((el, i) => {
        el.inert = prevInert[i] ?? false;
      });
    };
  }, [fullscreen, containerRef]);

  useEffect(() => {
    if (!fullscreen || suspendEscape) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.fullscreenElement) {
        setFullscreen(false);
        requestAnimationFrame(() => triggerRef?.current?.focus());
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [fullscreen, suspendEscape, triggerRef]);

  const exitFullscreen = useCallback(() => {
    const target = containerRef.current;
    onBeforeToggle?.();
    if (target && document.fullscreenElement === target) {
      void document.exitFullscreen().catch(() => setFullscreen(false));
      return;
    }
    setFullscreen(false);
    requestAnimationFrame(() => triggerRef?.current?.focus());
  }, [containerRef, triggerRef, onBeforeToggle]);

  const toggleFullscreen = useCallback(() => {
    const target = containerRef.current;
    if (!target) return;
    onBeforeToggle?.();
    if (document.fullscreenElement === target) {
      void document.exitFullscreen().catch(() => setFullscreen(false));
      return;
    }
    if (fullscreen) {
      const restoreToTrigger = isMobileFullscreen;
      setFullscreen(false);
      if (restoreToTrigger) {
        requestAnimationFrame(() => triggerRef?.current?.focus());
      }
      return;
    }
    if (isPhone) {
      setFullscreen(true);
      return;
    }
    if (typeof target.requestFullscreen === "function") {
      void target.requestFullscreen().catch(() => {
        setFullscreen(true);
      });
    } else {
      setFullscreen(true);
    }
  }, [containerRef, triggerRef, fullscreen, isMobileFullscreen, isPhone, onBeforeToggle]);

  return { fullscreen, isMobileFullscreen, toggleFullscreen, exitFullscreen };
}
