"use client";

// The graph's fullscreen view on phones.

import { Button, Heading, Text } from "@hypercerts-org/ui-react";
import { Search, SlidersHorizontal, Users, X } from "@hypercerts-org/ui-react/icons";
import { type ReactNode, type RefObject, useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import {
  GraphMobilePeekCard,
  GraphMobileTopBar,
  type MobileEdgePeek,
  type MobileNodePeek,
  type MobileSearchMatch,
} from "@/components/network/graph-mobile-peek";
import {
  GraphMobileFiltersBody,
  GraphMobileLegendFooter,
  GraphMobileSearchSheet,
} from "@/components/network/graph-mobile-sheets";
import { formatCount } from "@/lib/format";
import type {
  GraphBadgeKind,
  GraphFocusDepth,
  GraphNode,
  GraphScopeMode,
} from "@/lib/network/graph-model";
import type { Did } from "@/lib/records/identifiers";

type MobileSheet = "search" | "filters" | "accounts" | "details" | null;

export interface GraphMobileFullscreenProps {
  explorerRef: RefObject<HTMLDivElement | null>;
  summary: {
    nodeCount: number;
    edgeCount: number;
    scope: GraphScopeMode;
    onScopeChange: (next: GraphScopeMode) => void;
    hasTrusted: boolean;
    selectedTrustedCount: number;
    totalTrustedCount: number;
    hasNonDefaultFilters: boolean;
    activeKinds: readonly { kind: GraphBadgeKind; toneClass: string }[];
    showEveryoneWarning: boolean;
    isLoadingParticipation: boolean;
    showParticipationError: boolean;
    onRetryParticipation: () => void;
  };
  focus: {
    rootNode: GraphNode | null;
    depth: GraphFocusDepth;
    onClear: () => void;
  };
  searchState: {
    value: string;
    onChange: (next: string) => void;
    matches: readonly MobileSearchMatch[];
    quickJump: readonly { node: GraphNode; count: number }[];
    onPickAccount: (did: Did, outsideTrusted: boolean) => void;
  };
  selection: {
    nodePeek: MobileNodePeek | null;
    edgePeek: MobileEdgePeek | null;
    onClear: () => void;
    onFocusAccount: (did: Did) => void;
  };
  panels: {
    trustedEvaluators: ReactNode;
    connectionChips: ReactNode;
    focusControls: ReactNode;
    renderLeaderboard: (onPickedAccount: () => void) => ReactNode;
    renderInspector: (onFocusedAccount: () => void) => ReactNode;
  };
  onExitFullscreen: () => void;
}

/** Mobile fullscreen HUD for `/graph` (`< 48rem` & short landscape phones): edge-to-edge canvas + floating dock & sheets. */
export function GraphMobileFullscreen({
  explorerRef,
  summary,
  focus,
  searchState,
  selection,
  panels,
  onExitFullscreen,
}: GraphMobileFullscreenProps) {
  const [sheet, setSheet] = useState<MobileSheet>(null);
  const hudRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const peekDetailsButtonRef = useRef<HTMLButtonElement>(null);
  const dockButtonRefs = useRef<
    Partial<Record<Exclude<MobileSheet, null>, HTMLButtonElement | null>>
  >({});
  const lastTriggerRef = useRef<HTMLElement | null>(null);
  const prevSheetRef = useRef<MobileSheet>(null);

  const hasSelection = Boolean(selection.nodePeek || selection.edgePeek);
  const activeSheet: MobileSheet = sheet === "details" && !hasSelection ? null : sheet;

  const closeSheet = useCallback(
    (restoreFocus = true) => {
      const closing = activeSheet;
      setSheet(null);
      const savedTrigger = lastTriggerRef.current;
      lastTriggerRef.current = null;
      if (!restoreFocus) return;
      requestAnimationFrame(() => {
        if (closing === "details" && peekDetailsButtonRef.current?.isConnected) {
          peekDetailsButtonRef.current.focus();
          return;
        }
        if (savedTrigger?.isConnected && !savedTrigger.closest("[inert]")) {
          savedTrigger.focus();
          return;
        }
        const fallback = (closing && dockButtonRefs.current[closing]) || hudRef.current;
        fallback?.focus();
      });
    },
    [activeSheet],
  );

  const toggleSheet = useCallback(
    (next: Exclude<MobileSheet, null>, trigger?: HTMLElement | null) => {
      if (activeSheet === next) {
        closeSheet(true);
        return;
      }
      lastTriggerRef.current = trigger ?? null;
      if (next === "search") {
        // Focus synchronously inside the tap handler so iOS Safari opens the virtual keyboard.
        flushSync(() => setSheet("search"));
        searchInputRef.current?.focus();
        return;
      }
      setSheet(next);
    },
    [activeSheet, closeSheet],
  );

  // Move keyboard focus into the HUD when entering mobile fullscreen (since the canvas Maximize button unmounts).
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

  // Move focus into non-search sheets when they open so focus never drops to document.body.
  useEffect(() => {
    const prev = prevSheetRef.current;
    prevSheetRef.current = activeSheet;
    if (activeSheet && activeSheet !== "search" && activeSheet !== prev) {
      sheetRef.current?.focus();
    }
  }, [activeSheet]);

  // Make the underlying canvas / empty stage inert while any sheet is open.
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

  // Escape closes any open sheet first; pressing Escape again exits fullscreen.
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

  // Reset `sheet` if selection clears while Details is open so the next tap shows the Peek Card.
  useEffect(() => {
    if (sheet === "details" && !hasSelection) {
      setSheet(null);
      requestAnimationFrame(() => hudRef.current?.focus());
    }
  }, [sheet, hasSelection]);

  const dismissSheetToCanvas = useCallback(() => {
    setSheet(null);
    lastTriggerRef.current = null;
    requestAnimationFrame(() => hudRef.current?.focus());
  }, []);

  const renderBottomSheet = (
    title: string,
    ariaLabel: string,
    content: ReactNode,
    options?: { meta?: string; compact?: boolean; footer?: ReactNode },
  ) => (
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
          {options?.meta && (
            <Text as="span" size="body-sm" tone="muted" className="network-mobile-sheet-meta">
              {options.meta}
            </Text>
          )}
        </div>
        <button
          type="button"
          className="network-mobile-sheet-close"
          aria-label={`Close ${title.toLowerCase()}`}
          onClick={() => closeSheet(true)}
        >
          <X size={16} aria-hidden />
        </button>
      </div>
      <div
        className={`network-mobile-sheet-scroll${options?.compact ? " network-mobile-sheet-scroll--compact" : ""}`}
      >
        {content}
      </div>
      {options?.footer}
    </section>
  );

  const dockItems: readonly { id: Exclude<MobileSheet, null>; label: string; icon: ReactNode }[] = [
    { id: "search", label: "Search", icon: <Search size={16} aria-hidden /> },
    {
      id: "filters",
      label: "Filters",
      icon: (
        <span className="network-mobile-dock-icon-wrap">
          <SlidersHorizontal size={16} aria-hidden />
          {(summary.hasNonDefaultFilters || focus.rootNode) && (
            <span
              className={`network-mobile-dock-dot${summary.showEveryoneWarning ? " network-mobile-dock-dot--warn" : ""}`}
              aria-hidden
            />
          )}
        </span>
      ),
    },
    { id: "accounts", label: "Accounts", icon: <Users size={16} aria-hidden /> },
  ];

  const showPeek = activeSheet === null && hasSelection;

  return (
    <div ref={hudRef} tabIndex={-1} className="network-mobile-hud">
      <GraphMobileTopBar
        inert={activeSheet !== null}
        filtersOpen={activeSheet === "filters"}
        focusRootNode={focus.rootNode}
        focusDepth={focus.depth}
        scope={summary.scope}
        hasTrusted={summary.hasTrusted}
        nodeCount={summary.nodeCount}
        showEveryoneWarning={summary.showEveryoneWarning}
        isLoadingParticipation={summary.isLoadingParticipation}
        activeKinds={summary.activeKinds}
        onOpenFilters={(trigger) => toggleSheet("filters", trigger)}
        onClearFocus={focus.onClear}
        onExitFullscreen={onExitFullscreen}
      />

      {summary.showParticipationError && activeSheet === null && (
        <div className="network-mobile-alert frosted-hud frosted-hud--panel" role="status">
          <Text as="span" size="body-sm" tone="ink">
            Couldn&apos;t load participation
          </Text>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={summary.onRetryParticipation}
          >
            Retry
          </Button>
        </div>
      )}

      {hasSelection && (
        <GraphMobilePeekCard
          nodePeek={selection.nodePeek}
          edgePeek={selection.edgePeek}
          hidden={!showPeek}
          detailsButtonRef={peekDetailsButtonRef}
          onClearSelection={selection.onClear}
          onClearFocus={focus.onClear}
          onFocusAccount={selection.onFocusAccount}
          onOpenDetails={(trigger) => toggleSheet("details", trigger)}
        />
      )}

      {activeSheet !== null && (
        <>
          <div
            className="network-mobile-scrim"
            aria-hidden="true"
            onClick={() => closeSheet(true)}
          />

          {activeSheet === "search" && (
            <GraphMobileSearchSheet
              inputRef={searchInputRef}
              search={searchState.value}
              onSearchChange={searchState.onChange}
              searchMatches={searchState.matches}
              quickJumpAccounts={searchState.quickJump}
              onPickAccount={(did, outsideTrusted) => {
                searchState.onPickAccount(did, outsideTrusted);
                dismissSheetToCanvas();
              }}
              onClose={() => closeSheet(true)}
            />
          )}

          {activeSheet === "filters" &&
            renderBottomSheet(
              "Filters",
              "Graph filters",
              <GraphMobileFiltersBody
                scope={summary.scope}
                onScopeChange={summary.onScopeChange}
                hasTrusted={summary.hasTrusted}
                selectedTrustedCount={summary.selectedTrustedCount}
                totalTrustedCount={summary.totalTrustedCount}
                focusRootNode={focus.rootNode}
                onClearFocus={focus.onClear}
                focusControlsGroup={panels.focusControls}
                connectionChipsBar={panels.connectionChips}
                trustedEvaluatorsBody={panels.trustedEvaluators}
              />,
              {
                meta: `${formatCount(summary.nodeCount)} accounts · ${formatCount(summary.edgeCount)} connections`,
                footer: <GraphMobileLegendFooter onDone={() => closeSheet(true)} />,
              },
            )}

          {activeSheet === "accounts" &&
            renderBottomSheet(
              "Accounts",
              "Graph accounts",
              panels.renderLeaderboard(dismissSheetToCanvas),
              { compact: true },
            )}

          {activeSheet === "details" &&
            renderBottomSheet(
              selection.nodePeek ? "Account" : "Connection",
              "Selection details",
              panels.renderInspector(dismissSheetToCanvas),
              { compact: true },
            )}
        </>
      )}

      <div className="network-mobile-dock-wrap">
        <div className="network-mobile-dock frosted-hud" role="toolbar" aria-label="Graph tools">
          {dockItems.map(({ id, label, icon }) => (
            <button
              key={id}
              ref={(element) => {
                dockButtonRefs.current[id] = element;
              }}
              type="button"
              className="network-mobile-dock-btn"
              aria-pressed={activeSheet === id}
              onClick={(e) => toggleSheet(id, e.currentTarget)}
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
