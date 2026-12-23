"use client";

import { Avatar, Badge, Banner, Button } from "@hypercerts-org/ui-react";
import { avatarOf } from "@/components/actor";
import { Evaluation, Focus, Loader } from "@/components/icons";
import { degreeShortLabel } from "@/components/network/graph-meta";
import {
  type MobilePeekCardModel,
  NetworkMobileClearablePill,
  NetworkMobileTopShell,
} from "@/components/network/network-mobile-shells";
import { formatCount } from "@/lib/format";
import type {
  GraphBadgeKind,
  GraphFocusDepth,
  GraphNode,
  GraphScopeMode,
} from "@/lib/network/graph-model";

export interface MobileSearchMatch {
  node: GraphNode;
  connections: number;
  outsideTrusted: boolean;
}

export interface MobileNodePeek {
  node: GraphNode;
  outDegree: number;
  inDegree: number;
  mutualCount: number;
  trusted: boolean;
  hopLabel: string | null;
  isFocusedRoot: boolean;
}

export interface MobileEdgePeek {
  kindLabel: string;
  toneClass: string;
  dashed?: boolean;
  title: string;
  partiesLabel: string;
  note: string | null;
}

/** Shared search result row content used in both desktop combobox and mobile search sheet. */
export function SearchOptionContent({
  node,
  connections,
  outsideTrusted,
}: {
  node: GraphNode;
  connections: number;
  outsideTrusted: boolean;
}) {
  return (
    <>
      <Avatar {...avatarOf(node)} size="sm" />
      <span className="network-search-option-copy">
        <span className="network-search-option-name">{node.displayName}</span>
        <span className="network-search-option-handle">
          {node.handle ? `@${node.handle}` : node.did}
          {outsideTrusted ? " · Outside trusted" : ""}
        </span>
      </span>
      <span className="network-search-option-count">{connections}</span>
    </>
  );
}

/** Shared Everyone-scope warning banner so desktop and mobile filters stay in sync. */
export function EveryoneWarningBanner({ onSelectTrusted }: { onSelectTrusted: () => void }) {
  return (
    <Banner tone="warning" className="network-slim-banner">
      <span className="network-banner-inline">
        <span>Showing all public records, including unverified accounts and test data.</span>
        <Button type="button" variant="secondary" size="sm" onClick={onSelectTrusted}>
          Trusted only
        </Button>
      </span>
    </Banner>
  );
}

/** Top HUD row for mobile fullscreen: context/focus pill + Exit full screen button. */
export function GraphMobileTopBar({
  inert,
  filtersOpen,
  focusRootNode,
  focusDepth,
  scope,
  hasTrusted,
  nodeCount,
  showEveryoneWarning,
  isLoadingParticipation,
  activeKinds,
  onOpenFilters,
  onClearFocus,
  onExitFullscreen,
}: {
  inert: boolean;
  filtersOpen: boolean;
  focusRootNode: GraphNode | null;
  focusDepth: GraphFocusDepth;
  scope: GraphScopeMode;
  hasTrusted: boolean;
  nodeCount: number;
  showEveryoneWarning: boolean;
  isLoadingParticipation: boolean;
  activeKinds: readonly { kind: GraphBadgeKind; toneClass: string }[];
  onOpenFilters: (trigger: HTMLElement) => void;
  onClearFocus: () => void;
  onExitFullscreen: () => void;
}) {
  return (
    <NetworkMobileTopShell inert={inert} onExit={onExitFullscreen}>
      {focusRootNode ? (
        <NetworkMobileClearablePill
          filtersOpen={filtersOpen}
          mainAriaLabel={`Focused on ${focusRootNode.displayName}, ${degreeShortLabel(focusDepth)}. Open focus filters`}
          clearAriaLabel="Exit focus"
          onOpenFilters={onOpenFilters}
          onClear={onClearFocus}
        >
          <Avatar {...avatarOf(focusRootNode)} size="sm" />
          <span className="network-mobile-pill-label">{focusRootNode.displayName}</span>
          <span className="network-mobile-pill-meta">{degreeShortLabel(focusDepth)}</span>
        </NetworkMobileClearablePill>
      ) : (
        <button
          type="button"
          className="network-mobile-pill network-mobile-status-pill frosted-hud"
          onClick={(e) => onOpenFilters(e.currentTarget)}
          aria-expanded={filtersOpen}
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
    </NetworkMobileTopShell>
  );
}

/** Builds the compact peek card model when a node or connection is tapped. */
export function buildGraphPeekCard({
  nodePeek,
  edgePeek,
  onClearFocus,
  onFocusAccount,
}: {
  nodePeek: MobileNodePeek | null;
  edgePeek: MobileEdgePeek | null;
  onClearFocus: () => void;
  onFocusAccount: (did: string) => void;
}): MobilePeekCardModel | null {
  if (!nodePeek && !edgePeek) return null;

  if (nodePeek) {
    return {
      ariaLabel: `Selected account: ${nodePeek.node.displayName}`,
      leading: <Avatar {...avatarOf(nodePeek.node)} size="sm" />,
      title: nodePeek.node.displayName,
      badge: nodePeek.trusted ? (
        <Badge variant="success" icon={<Evaluation size={11} aria-hidden />}>
          Trusted
        </Badge>
      ) : null,
      meta: nodePeek.node.handle ? `@${nodePeek.node.handle}` : (nodePeek.hopLabel ?? "Account"),
      stats: `${nodePeek.outDegree} given · ${nodePeek.inDegree} received${
        nodePeek.mutualCount > 0 ? ` · ${nodePeek.mutualCount} mutual` : ""
      }`,
      primaryAction: nodePeek.isFocusedRoot ? (
        <Button type="button" variant="secondary" size="sm" onClick={onClearFocus}>
          Exit focus
        </Button>
      ) : (
        <Button
          type="button"
          variant="primary"
          size="sm"
          onClick={() => onFocusAccount(nodePeek.node.did)}
        >
          <Focus size={13} aria-hidden />
          Focus
        </Button>
      ),
    };
  }

  const edge = edgePeek as MobileEdgePeek;
  return {
    ariaLabel: `Selected connection: ${edge.title}`,
    leading: (
      <span
        className={`network-swatch network-swatch-line ${edge.toneClass}${edge.dashed ? " network-swatch-dashed" : ""}`}
        aria-hidden
      />
    ),
    title: edge.title,
    meta: edge.partiesLabel,
    stats: edge.note ? `“${edge.note}”` : edge.kindLabel,
  };
}
