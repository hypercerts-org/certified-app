"use client";

import { Avatar, Button, Heading, Text } from "@hypercerts-org/ui-react";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { avatarOf } from "@/components/actor";
import { Loader, Minimize, Search, SlidersHorizontal, Users, X } from "@/components/icons";
import { degreeShortLabel } from "@/components/network/graph-meta";
import {
  GraphMobileFiltersBody,
  GraphMobileLegendFooter,
  GraphMobilePeekCard,
  GraphMobileSearchSheet,
  type MobileEdgePeek,
  type MobileNodePeek,
  type MobileSearchMatch,
} from "@/components/network/graph-mobile-peek";
import { formatCount } from "@/lib/format";
import type {
  GraphBadgeKind,
  GraphFocusDepth,
  GraphNode,
  GraphScopeMode,
} from "@/lib/network/graph-model";

type MobileSheet = "search" | "filters" | "accounts" | "details" | null;

export interface GraphMobileFullscreenProps {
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
  focusRootNode: GraphNode | null;
  focusDepth: GraphFocusDepth;
  focusNonce: number;
  onClearFocus: () => void;
  search: string;
  onSearchChange: (next: string) => void;
  searchMatches: readonly MobileSearchMatch[];
  quickJumpAccounts: readonly { node: GraphNode; count: number }[];
  onPickSearchAccount: (did: string, outsideTrusted: boolean) => void;
  selectedNodePeek: MobileNodePeek | null;
  selectedEdgePeek: MobileEdgePeek | null;
  onClearSelection: () => void;
  onFocusAccount: (did: string) => void;
  trustedEvaluatorsBody: ReactNode;
  connectionChipsBar: ReactNode;
  focusControlsGroup: ReactNode;
  leaderboardBody: ReactNode;
  inspectorBody: ReactNode;
  onExitFullscreen: () => void;
}

/** Mobile fullscreen HUD for `/graph` (`< 48rem`): edge-to-edge canvas + floating dock & sheets. */
export function GraphMobileFullscreen(props: GraphMobileFullscreenProps) {
  const {
    nodeCount,
    edgeCount,
    scope,
    onScopeChange,
    hasTrusted,
    selectedTrustedCount,
    totalTrustedCount,
    hasNonDefaultFilters,
    activeKinds,
    showEveryoneWarning,
    isLoadingParticipation,
    showParticipationError,
    onRetryParticipation,
    focusRootNode,
    focusDepth,
    focusNonce,
    onClearFocus,
    search,
    onSearchChange,
    searchMatches,
    quickJumpAccounts,
    onPickSearchAccount,
    selectedNodePeek,
    selectedEdgePeek,
    onClearSelection,
    onFocusAccount,
    trustedEvaluatorsBody,
    connectionChipsBar,
    focusControlsGroup,
    leaderboardBody,
    inspectorBody,
    onExitFullscreen,
  } = props;
  const [sheet, setSheet] = useState<MobileSheet>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const lastTriggerRef = useRef<HTMLElement | null>(null);
  const prevFocusRootDidRef = useRef(focusRootNode?.did ?? null);
  const prevFocusNonceRef = useRef(focusNonce);

  const hasSelection = Boolean(selectedNodePeek || selectedEdgePeek);
  const activeSheet: MobileSheet = sheet === "details" && !hasSelection ? null : sheet;

  const closeSheet = useCallback((restoreFocus = true) => {
    setSheet(null);
    const target = lastTriggerRef.current;
    lastTriggerRef.current = null;
    if (restoreFocus && target?.isConnected) {
      requestAnimationFrame(() => target.focus());
    }
  }, []);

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

  // Lock background page scroll while the fixed fullscreen overlay is open.
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, []);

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

  // Keep sheet state synchronized when selection clears, an account is picked, or focus changes.
  useEffect(() => {
    if (sheet === "details" && !hasSelection) setSheet(null);
  }, [sheet, hasSelection]);
  useEffect(() => {
    if (focusNonce === prevFocusNonceRef.current) return;
    prevFocusNonceRef.current = focusNonce;
    if (sheet === "accounts") setSheet(null);
  }, [focusNonce, sheet]);
  useEffect(() => {
    const nextDid = focusRootNode?.did ?? null;
    if (nextDid === prevFocusRootDidRef.current) return;
    prevFocusRootDidRef.current = nextDid;
    if (nextDid && (sheet === "details" || sheet === "search")) setSheet(null);
  }, [focusRootNode?.did, sheet]);

  const renderBottomSheet = (
    title: string,
    ariaLabel: string,
    content: ReactNode,
    options?: { meta?: string; scrollClass?: string; footer?: ReactNode },
  ) => (
    <section
      className="network-mobile-sheet network-mobile-sheet--bottom frosted-hud"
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
        className={`network-mobile-sheet-scroll${options?.scrollClass ? ` ${options.scrollClass}` : ""}`}
      >
        {content}
      </div>
      {options?.footer}
    </section>
  );

  const dockItems: readonly {
    id: Exclude<MobileSheet, null>;
    label: string;
    icon: ReactNode;
  }[] = [
    { id: "search", label: "Search", icon: <Search size={16} aria-hidden /> },
    {
      id: "filters",
      label: "Filters",
      icon: (
        <span className="network-mobile-dock-icon-wrap">
          <SlidersHorizontal size={16} aria-hidden />
          {(hasNonDefaultFilters || focusRootNode) && (
            <span
              className={`network-mobile-dock-dot${showEveryoneWarning ? " network-mobile-dock-dot--warn" : ""}`}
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
    <div className="network-mobile-hud">
      {/* Top floating bar: context/focus pill on left, single Exit button on right */}
      <div className="network-mobile-top" inert={activeSheet !== null}>
        {focusRootNode ? (
          <div className="network-mobile-pill network-mobile-focus-pill frosted-hud">
            <button
              type="button"
              className="network-mobile-pill-main"
              onClick={(e) => toggleSheet("filters", e.currentTarget)}
              aria-expanded={activeSheet === "filters"}
              aria-label={`Focused on ${focusRootNode.displayName}, ${degreeShortLabel(focusDepth)}. Open focus filters`}
            >
              <Avatar {...avatarOf(focusRootNode)} size="sm" />
              <span className="network-mobile-pill-label">{focusRootNode.displayName}</span>
              <span className="network-mobile-pill-meta">{degreeShortLabel(focusDepth)}</span>
            </button>
            <button
              type="button"
              className="network-mobile-pill-clear"
              aria-label="Exit focus"
              onClick={onClearFocus}
            >
              <X size={14} aria-hidden />
            </button>
          </div>
        ) : (
          <button
            type="button"
            className="network-mobile-pill network-mobile-status-pill frosted-hud"
            onClick={(e) => toggleSheet("filters", e.currentTarget)}
            aria-expanded={activeSheet === "filters"}
            aria-label={`Graph filters: ${scope === "trusted" && hasTrusted ? "Trusted" : "Everyone"}, ${formatCount(nodeCount)} accounts`}
          >
            {showEveryoneWarning && <span className="network-mobile-warn-dot" aria-hidden />}
            <span className="network-mobile-pill-label">
              {scope === "trusted" && hasTrusted ? "Trusted" : "Everyone"}
            </span>
            <span className="network-mobile-pill-meta">{formatCount(nodeCount)}</span>
            <span className="network-mobile-kind-dots" aria-hidden>
              {isLoadingParticipation ? (
                <Loader size={12} className="network-spin" />
              ) : (
                activeKinds.map(({ kind, toneClass }) => (
                  <span key={kind} className={`network-mobile-kind-dot ${toneClass}`} />
                ))
              )}
            </span>
          </button>
        )}

        <button
          type="button"
          className="network-mobile-exit frosted-hud"
          aria-label="Exit full screen"
          onClick={onExitFullscreen}
        >
          <Minimize size={17} aria-hidden />
        </button>
      </div>

      {showParticipationError && activeSheet === null && (
        <div className="network-mobile-alert frosted-hud" role="status">
          <Text as="span" size="body-sm" tone="ink">
            Couldn&apos;t load participation
          </Text>
          <Button type="button" variant="secondary" size="sm" onClick={onRetryParticipation}>
            Retry
          </Button>
        </div>
      )}

      {showPeek && (
        <GraphMobilePeekCard
          nodePeek={selectedNodePeek}
          edgePeek={selectedEdgePeek}
          onClearSelection={onClearSelection}
          onClearFocus={onClearFocus}
          onFocusAccount={onFocusAccount}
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
              search={search}
              onSearchChange={onSearchChange}
              searchMatches={searchMatches}
              quickJumpAccounts={quickJumpAccounts}
              onPickAccount={(did, outsideTrusted) => {
                onPickSearchAccount(did, outsideTrusted);
                closeSheet(false);
              }}
              onClose={() => closeSheet(true)}
            />
          )}

          {activeSheet === "filters" &&
            renderBottomSheet(
              "Filters",
              "Graph filters",
              <GraphMobileFiltersBody
                scope={scope}
                onScopeChange={onScopeChange}
                hasTrusted={hasTrusted}
                selectedTrustedCount={selectedTrustedCount}
                totalTrustedCount={totalTrustedCount}
                focusRootNode={focusRootNode}
                onClearFocus={onClearFocus}
                focusControlsGroup={focusControlsGroup}
                connectionChipsBar={connectionChipsBar}
                trustedEvaluatorsBody={trustedEvaluatorsBody}
              />,
              {
                meta: `${formatCount(nodeCount)} accounts · ${formatCount(edgeCount)} connections`,
                footer: <GraphMobileLegendFooter onDone={() => closeSheet(true)} />,
              },
            )}

          {activeSheet === "accounts" &&
            renderBottomSheet("Accounts", "Graph accounts", leaderboardBody, {
              scrollClass: "network-mobile-sheet-scroll--flush",
            })}

          {activeSheet === "details" &&
            renderBottomSheet(
              selectedNodePeek ? "Account" : "Connection",
              "Selection details",
              inspectorBody,
              { scrollClass: "network-mobile-sheet-scroll--inspector" },
            )}
        </>
      )}

      <div className="network-mobile-dock-wrap">
        <div className="network-mobile-dock frosted-hud" role="toolbar" aria-label="Graph tools">
          {dockItems.map(({ id, label, icon }) => (
            <button
              key={id}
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
