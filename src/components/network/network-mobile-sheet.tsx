"use client";

import { Heading, Text } from "@hypercerts-org/ui-react";
import { type ReactNode, type RefObject, useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Search, X } from "@/components/icons";
import {
  type MobilePeekCardModel,
  NetworkMobileFiltersIcon,
  NetworkMobilePeekShell,
} from "@/components/network/network-mobile-shells";

export type MobileHudSheet<Third extends string> = "search" | "filters" | Third | "details";

/**
 * Shared mobile fullscreen HUD sheet state & accessibility controller for `/graph` and `/map`:
 * - Synchronous search input focus via `flushSync` so iOS Safari opens the virtual keyboard
 * - Focus handoff into HUD on enter, into non-search sheets on open, and back to triggers on close
 * - Marks `.network-split` `inert` while any sheet is open
 * - Two-step Escape handling: closes an open sheet first, exits fullscreen on second press
 */
export type MobileHudController<T extends string> = ReturnType<typeof useMobileHudSheets<T>>;

function useMobileHudSheets<T extends string>({
  explorerRef,
  hasSelection,
  detailsSheetId,
  searchSheetId,
  onExitFullscreen,
}: {
  explorerRef: RefObject<HTMLDivElement | null>;
  hasSelection: boolean;
  detailsSheetId: T;
  searchSheetId: T;
  onExitFullscreen: () => void;
}) {
  const [sheet, setSheet] = useState<T | null>(null);
  const hudRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const peekDetailsBtnRef = useRef<HTMLButtonElement>(null);
  const dockBtnRefs = useRef<Partial<Record<T, HTMLButtonElement | null>>>({});
  const lastTriggerRef = useRef<HTMLElement | null>(null);
  const prevSheetRef = useRef<T | null>(null);

  const activeSheet: T | null = sheet === detailsSheetId && !hasSelection ? null : sheet;

  const closeSheet = useCallback(
    (restoreFocus = true) => {
      const closing = activeSheet;
      setSheet(null);
      const savedTrigger = lastTriggerRef.current;
      lastTriggerRef.current = null;
      if (!restoreFocus) return;
      requestAnimationFrame(() => {
        if (closing === detailsSheetId && peekDetailsBtnRef.current?.isConnected) {
          peekDetailsBtnRef.current.focus();
          return;
        }
        if (savedTrigger?.isConnected && !savedTrigger.closest("[inert]")) {
          savedTrigger.focus();
          return;
        }
        const fallback = (closing && dockBtnRefs.current[closing]) || hudRef.current;
        fallback?.focus();
      });
    },
    [activeSheet, detailsSheetId],
  );

  const toggleSheet = useCallback(
    (next: T, trigger?: HTMLElement | null) => {
      if (activeSheet === next) {
        closeSheet(true);
        return;
      }
      lastTriggerRef.current = trigger ?? null;
      if (next === searchSheetId) {
        flushSync(() => setSheet(searchSheetId));
        searchInputRef.current?.focus();
        return;
      }
      setSheet(next);
    },
    [activeSheet, closeSheet, searchSheetId],
  );

  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      if (
        document.activeElement === document.body ||
        !explorerRef.current?.contains(document.activeElement)
      ) {
        hudRef.current?.focus();
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [explorerRef]);

  useEffect(() => {
    const prev = prevSheetRef.current;
    prevSheetRef.current = activeSheet;
    if (activeSheet && activeSheet !== searchSheetId && activeSheet !== prev) {
      sheetRef.current?.focus();
    }
  }, [activeSheet, searchSheetId]);

  useEffect(() => {
    if (!activeSheet) return;
    const split = explorerRef.current?.querySelector<HTMLElement>(".network-split");
    if (!split) return;
    const prevInert = split.inert;
    split.inert = true;
    return () => {
      split.inert = prevInert;
    };
  }, [activeSheet, explorerRef]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      if (activeSheet) closeSheet(true);
      else onExitFullscreen();
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [activeSheet, closeSheet, onExitFullscreen]);

  useEffect(() => {
    if (sheet === detailsSheetId && !hasSelection) {
      setSheet(null);
      requestAnimationFrame(() => hudRef.current?.focus());
    }
  }, [sheet, detailsSheetId, hasSelection]);

  const dismissSheetToCanvas = useCallback(() => {
    setSheet(null);
    lastTriggerRef.current = null;
    requestAnimationFrame(() => hudRef.current?.focus());
  }, []);

  return {
    activeSheet,
    refs: {
      hud: hudRef,
      sheet: sheetRef,
      searchInput: searchInputRef,
      peekDetailsBtn: peekDetailsBtnRef,
      dockBtns: dockBtnRefs,
    },
    closeSheet,
    toggleSheet,
    dismissSheetToCanvas,
  };
}

/** Frosted bottom-anchored floating sheet shared by `/graph` and `/map` mobile fullscreen HUDs. */
function NetworkMobileBottomSheet({
  sheetRef,
  title,
  ariaLabel,
  meta,
  compact = false,
  footer,
  onClose,
  children,
}: {
  sheetRef: RefObject<HTMLElement | null>;
  title: string;
  ariaLabel: string;
  meta?: string;
  compact?: boolean;
  footer?: ReactNode;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <section
      ref={sheetRef}
      tabIndex={-1}
      className="network-mobile-sheet network-mobile-sheet--bottom frosted-hud frosted-hud--panel"
      aria-label={ariaLabel}
    >
      <div className="network-mobile-sheet-head">
        <div className="network-mobile-sheet-title-group">
          <Heading level={2} size="heading">
            {title}
          </Heading>
          {meta && (
            <Text as="span" size="body-sm" tone="muted" className="network-mobile-sheet-meta">
              {meta}
            </Text>
          )}
        </div>
        <button
          type="button"
          className="network-mobile-sheet-close"
          aria-label={`Close ${title.toLowerCase()}`}
          onClick={onClose}
        >
          <X size={16} aria-hidden />
        </button>
      </div>
      <div
        className={`network-mobile-sheet-scroll${compact ? " network-mobile-sheet-scroll--compact" : ""}`}
      >
        {children}
      </div>
      {footer}
    </section>
  );
}

export type MobileBottomSheetSpec = {
  title: string;
  ariaLabel: string;
  meta?: string;
  compact?: boolean;
  footer?: ReactNode;
  content: ReactNode;
};

/** Complete mobile fullscreen HUD frame (focus/inert/Escape, top bar, peek, scrim, sheet, dock). */
export function NetworkMobileHudFrame<Third extends string>({
  explorerRef,
  peekCard,
  onClearSelection,
  dockAriaLabel,
  filtersActive,
  filtersWarning = false,
  thirdDock,
  onExitFullscreen,
  renderTopBar,
  renderAlert,
  renderSearchSheet,
  getBottomSheet,
}: {
  explorerRef: RefObject<HTMLDivElement | null>;
  peekCard: MobilePeekCardModel | null;
  onClearSelection: () => void;
  dockAriaLabel: string;
  filtersActive: boolean;
  filtersWarning?: boolean;
  thirdDock: { id: Third; label: string; icon: ReactNode };
  onExitFullscreen: () => void;
  renderTopBar: (hud: MobileHudController<MobileHudSheet<Third>>) => ReactNode;
  renderAlert?: (hud: MobileHudController<MobileHudSheet<Third>>) => ReactNode;
  renderSearchSheet: (hud: MobileHudController<MobileHudSheet<Third>>) => ReactNode;
  getBottomSheet: (
    sheet: "filters" | Third | "details",
    hud: MobileHudController<MobileHudSheet<Third>>,
  ) => MobileBottomSheetSpec;
}) {
  type Sheet = MobileHudSheet<Third>;
  const hasSelection = peekCard !== null;
  const hud = useMobileHudSheets<Sheet>({
    explorerRef,
    hasSelection,
    detailsSheetId: "details",
    searchSheetId: "search",
    onExitFullscreen,
  });
  const showPeek = hud.activeSheet === null && hasSelection;

  const dockItems: readonly { id: Sheet; label: string; icon: ReactNode }[] = [
    { id: "search", label: "Search", icon: <Search size={16} aria-hidden /> },
    {
      id: "filters",
      label: "Filters",
      icon: <NetworkMobileFiltersIcon active={filtersActive} warning={filtersWarning} />,
    },
    thirdDock,
  ];

  const activeBottomSpec =
    hud.activeSheet && hud.activeSheet !== "search" ? getBottomSheet(hud.activeSheet, hud) : null;

  return (
    <div ref={hud.refs.hud} tabIndex={-1} className="network-mobile-hud">
      {renderTopBar(hud)}
      {renderAlert?.(hud)}
      {peekCard && (
        <NetworkMobilePeekShell
          card={peekCard}
          hidden={!showPeek}
          detailsButtonRef={hud.refs.peekDetailsBtn}
          onClearSelection={onClearSelection}
          onOpenDetails={(trigger) => hud.toggleSheet("details", trigger)}
        />
      )}

      {hud.activeSheet !== null && (
        <>
          <div
            className="network-mobile-scrim"
            aria-hidden="true"
            onClick={() => hud.closeSheet(true)}
          />
          {hud.activeSheet === "search"
            ? renderSearchSheet(hud)
            : activeBottomSpec && (
                <NetworkMobileBottomSheet
                  sheetRef={hud.refs.sheet}
                  title={activeBottomSpec.title}
                  ariaLabel={activeBottomSpec.ariaLabel}
                  meta={activeBottomSpec.meta}
                  compact={activeBottomSpec.compact}
                  footer={activeBottomSpec.footer}
                  onClose={() => hud.closeSheet(true)}
                >
                  {activeBottomSpec.content}
                </NetworkMobileBottomSheet>
              )}
        </>
      )}

      <div className="network-mobile-dock-wrap">
        <div className="network-mobile-dock frosted-hud" role="toolbar" aria-label={dockAriaLabel}>
          {dockItems.map(({ id, label, icon }) => (
            <button
              key={id}
              ref={(el) => {
                hud.refs.dockBtns.current[id] = el;
              }}
              type="button"
              className="network-mobile-dock-btn"
              aria-pressed={hud.activeSheet === id}
              onClick={(e) => hud.toggleSheet(id, e.currentTarget)}
            >
              {icon}
              <span>{label}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
