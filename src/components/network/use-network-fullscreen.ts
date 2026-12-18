"use client";

import {
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

const useIsomorphicLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

// Covers portrait phones (< 48rem) and short landscape touch phones (e.g. 852×393)
// so rotating a phone in fullscreen keeps the mobile HUD instead of crushing desktop split view.
const PHONE_MEDIA_QUERY = "(max-width: 47.999rem), (max-height: 31.25rem) and (pointer: coarse)";

function subscribePhoneMedia(onChange: () => void): () => void {
  const mql = window.matchMedia(PHONE_MEDIA_QUERY);
  mql.addEventListener("change", onChange);
  return () => mql.removeEventListener("change", onChange);
}

/** True on phones (portrait or short touch landscape) where fullscreen uses the floating HUD. */
function useIsPhoneViewport(): boolean {
  return useSyncExternalStore(
    subscribePhoneMedia,
    () => window.matchMedia(PHONE_MEDIA_QUERY).matches,
    () => false,
  );
}

const SITE_CHROME_SELECTOR =
  ".site-header, .app-sidebar, .sidebar-toggle-rail, .site-footer, .bottom-nav-wrap";

/**
 * Shared desktop + mobile fullscreen lifecycle for network explorers (`/graph`, `/map`).
 * Uses a fixed `100dvh` overlay on phones (and when native fullscreen is blocked) so
 * iOS Safari and Android Chrome behave identically and keyboards work inside sheets.
 */
export function useNetworkFullscreen({
  explorerRef,
  escapeBlocked = false,
  onBeforeToggle,
  onResetOnHide,
}: {
  explorerRef: RefObject<HTMLDivElement | null>;
  escapeBlocked?: boolean;
  onBeforeToggle?: () => void;
  onResetOnHide?: () => void;
}) {
  const [fullscreen, setFullscreen] = useState(false);
  const isPhone = useIsPhoneViewport();
  const isMobileFullscreen = fullscreen && isPhone;
  const fullscreenButtonRef = useRef<HTMLButtonElement>(null);

  const onBeforeToggleRef = useRef(onBeforeToggle);
  onBeforeToggleRef.current = onBeforeToggle;
  const onResetOnHideRef = useRef(onResetOnHide);
  onResetOnHideRef.current = onResetOnHide;

  useEffect(() => {
    const onFsChange = () => {
      const target = explorerRef.current;
      setFullscreen(Boolean(target && document.fullscreenElement === target));
    };
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, [explorerRef]);

  // Reset transient fullscreen & overlay states when Next.js <Activity> hides the route.
  useIsomorphicLayoutEffect(() => {
    return () => {
      setFullscreen(false);
      onResetOnHideRef.current?.();
    };
  }, []);

  // Lock background scroll and keep site chrome inert whenever fixed-overlay fullscreen is active.
  useEffect(() => {
    if (!fullscreen || document.fullscreenElement === explorerRef.current) return;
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
  }, [fullscreen, explorerRef]);

  useEffect(() => {
    if (!fullscreen || isMobileFullscreen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !escapeBlocked && !document.fullscreenElement) {
        setFullscreen(false);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [fullscreen, isMobileFullscreen, escapeBlocked]);

  const toggleFullscreen = useCallback(() => {
    const target = explorerRef.current;
    if (!target) return;
    onBeforeToggleRef.current?.();
    if (document.fullscreenElement === target) {
      void document.exitFullscreen().catch(() => setFullscreen(false));
      return;
    }
    if (fullscreen) {
      const restoreToCanvas = isMobileFullscreen;
      setFullscreen(false);
      if (restoreToCanvas) {
        requestAnimationFrame(() => fullscreenButtonRef.current?.focus());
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
  }, [explorerRef, fullscreen, isMobileFullscreen, isPhone]);

  return {
    fullscreen,
    isPhone,
    isMobileFullscreen,
    fullscreenButtonRef,
    toggleFullscreen,
  };
}
