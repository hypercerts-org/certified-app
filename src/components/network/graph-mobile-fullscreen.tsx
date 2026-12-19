"use client";

import { Button, Text } from "@hypercerts-org/ui-react";
import type { ReactNode, RefObject } from "react";
import { Users } from "@/components/icons";
import {
  buildGraphPeekCard,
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
import { NetworkMobileHudFrame } from "@/components/network/network-mobile-sheet";
import { formatCount } from "@/lib/format";
import type {
  GraphBadgeKind,
  GraphFocusDepth,
  GraphNode,
  GraphScopeMode,
} from "@/lib/network/graph-model";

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
    onPickAccount: (did: string, outsideTrusted: boolean) => void;
  };
  selection: {
    nodePeek: MobileNodePeek | null;
    edgePeek: MobileEdgePeek | null;
    onClear: () => void;
    onFocusAccount: (did: string) => void;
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
  const peekCard = buildGraphPeekCard({
    nodePeek: selection.nodePeek,
    edgePeek: selection.edgePeek,
    onClearFocus: focus.onClear,
    onFocusAccount: selection.onFocusAccount,
  });

  return (
    <NetworkMobileHudFrame<"accounts">
      explorerRef={explorerRef}
      peekCard={peekCard}
      onClearSelection={selection.onClear}
      dockAriaLabel="Graph tools"
      filtersActive={Boolean(summary.hasNonDefaultFilters || focus.rootNode)}
      filtersWarning={summary.showEveryoneWarning}
      thirdDock={{ id: "accounts", label: "Accounts", icon: <Users size={16} aria-hidden /> }}
      onExitFullscreen={onExitFullscreen}
      renderTopBar={(hud) => (
        <GraphMobileTopBar
          inert={hud.activeSheet !== null}
          filtersOpen={hud.activeSheet === "filters"}
          focusRootNode={focus.rootNode}
          focusDepth={focus.depth}
          scope={summary.scope}
          hasTrusted={summary.hasTrusted}
          nodeCount={summary.nodeCount}
          showEveryoneWarning={summary.showEveryoneWarning}
          isLoadingParticipation={summary.isLoadingParticipation}
          activeKinds={summary.activeKinds}
          onOpenFilters={(trigger) => hud.toggleSheet("filters", trigger)}
          onClearFocus={focus.onClear}
          onExitFullscreen={onExitFullscreen}
        />
      )}
      renderAlert={(hud) =>
        summary.showParticipationError && hud.activeSheet === null ? (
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
        ) : null
      }
      renderSearchSheet={(hud) => (
        <GraphMobileSearchSheet
          inputRef={hud.refs.searchInput}
          search={searchState.value}
          onSearchChange={searchState.onChange}
          searchMatches={searchState.matches}
          quickJumpAccounts={searchState.quickJump}
          onPickAccount={(did, outsideTrusted) => {
            searchState.onPickAccount(did, outsideTrusted);
            hud.dismissSheetToCanvas();
          }}
          onClose={() => hud.closeSheet(true)}
        />
      )}
      getBottomSheet={(sheet, hud) => {
        if (sheet === "filters") {
          return {
            title: "Filters",
            ariaLabel: "Graph filters",
            meta: `${formatCount(summary.nodeCount)} accounts · ${formatCount(summary.edgeCount)} connections`,
            footer: <GraphMobileLegendFooter onDone={() => hud.closeSheet(true)} />,
            content: (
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
              />
            ),
          };
        }
        if (sheet === "accounts") {
          return {
            title: "Accounts",
            ariaLabel: "Graph accounts",
            compact: true,
            content: panels.renderLeaderboard(hud.dismissSheetToCanvas),
          };
        }
        return {
          title: selection.nodePeek ? "Account" : "Connection",
          ariaLabel: "Selection details",
          compact: true,
          content: panels.renderInspector(hud.dismissSheetToCanvas),
        };
      }}
    />
  );
}
