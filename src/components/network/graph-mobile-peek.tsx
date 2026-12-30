"use client";

// The graph's phone top bar and preview card, and the search rows and banner
// desktop shares.

import { Avatar, Badge, Banner, Button } from "@hypercerts-org/ui-react";
import { Evaluation, Focus, Loader, Minimize, X } from "@hypercerts-org/ui-react/icons";
import type { ReactNode, RefObject } from "react";
import { toAvatarProps } from "@/components/accounts/actor";
import { getDegreeLabel } from "@/components/network/graph-meta";
import { formatCount } from "@/lib/format";
import type {
  GraphBadgeKind,
  GraphFocusDepth,
  GraphNode,
  GraphScopeMode,
} from "@/lib/network/graph-model";
import type { Did } from "@/lib/records/identifiers";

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
      <Avatar {...toAvatarProps(node)} size="sm" />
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
    <div className="network-mobile-top" inert={inert}>
      {focusRootNode ? (
        <div className="network-mobile-pill network-mobile-focus-pill frosted-hud">
          <button
            type="button"
            className="network-mobile-pill-main"
            onClick={(e) => onOpenFilters(e.currentTarget)}
            aria-expanded={filtersOpen}
            aria-label={`Focused on ${focusRootNode.displayName}, ${getDegreeLabel(focusDepth)}. Open focus filters`}
          >
            <Avatar {...toAvatarProps(focusRootNode)} size="sm" />
            <span className="network-mobile-pill-label">{focusRootNode.displayName}</span>
            <span className="network-mobile-pill-meta">{getDegreeLabel(focusDepth)}</span>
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

      <button
        type="button"
        className="network-mobile-exit frosted-hud"
        aria-label="Exit full screen"
        onClick={onExitFullscreen}
      >
        <Minimize size={17} aria-hidden />
      </button>
    </div>
  );
}

/** Compact floating peek card shown above the dock when a node or connection is tapped. */
export function GraphMobilePeekCard({
  nodePeek,
  edgePeek,
  hidden = false,
  detailsButtonRef,
  onClearSelection,
  onClearFocus,
  onFocusAccount,
  onOpenDetails,
}: {
  nodePeek: MobileNodePeek | null;
  edgePeek: MobileEdgePeek | null;
  hidden?: boolean;
  detailsButtonRef?: RefObject<HTMLButtonElement | null>;
  onClearSelection: () => void;
  onClearFocus: () => void;
  onFocusAccount: (did: Did) => void;
  onOpenDetails: (trigger: HTMLElement) => void;
}) {
  if (!nodePeek && !edgePeek) return null;

  let ariaLabel: string;
  let leading: ReactNode;
  let title: string;
  let badge: ReactNode = null;
  let meta: string;
  let stats: string;
  let primaryAction: ReactNode = null;

  if (nodePeek) {
    ariaLabel = `Selected account: ${nodePeek.node.displayName}`;
    leading = <Avatar {...toAvatarProps(nodePeek.node)} size="sm" />;
    title = nodePeek.node.displayName;
    if (nodePeek.trusted) {
      badge = (
        <Badge variant="success" icon={<Evaluation size={11} aria-hidden />}>
          Trusted
        </Badge>
      );
    }
    meta = nodePeek.node.handle ? `@${nodePeek.node.handle}` : (nodePeek.hopLabel ?? "Account");
    stats = `${nodePeek.outDegree} given · ${nodePeek.inDegree} received${
      nodePeek.mutualCount > 0 ? ` · ${nodePeek.mutualCount} mutual` : ""
    }`;
    primaryAction = nodePeek.isFocusedRoot ? (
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
    );
  } else {
    const edge = edgePeek as MobileEdgePeek;
    ariaLabel = `Selected connection: ${edge.title}`;
    leading = (
      <span
        className={`network-swatch network-swatch-line ${edge.toneClass}${edge.dashed ? " network-swatch-dashed" : ""}`}
        aria-hidden
      />
    );
    title = edge.title;
    meta = edge.partiesLabel;
    stats = edge.note ? `“${edge.note}”` : edge.kindLabel;
  }

  return (
    <section
      className="network-mobile-peek frosted-hud frosted-hud--panel"
      aria-label={ariaLabel}
      hidden={hidden}
      inert={hidden}
    >
      <div className="network-mobile-peek-head">
        <button
          type="button"
          className="network-mobile-peek-identity"
          onClick={(e) => onOpenDetails(e.currentTarget)}
        >
          {leading}
          <span className="network-mobile-peek-copy">
            <span className="network-mobile-peek-name">
              <span className="network-mobile-peek-name-text">{title}</span>
              {badge}
            </span>
            <span className="network-mobile-peek-meta">{meta}</span>
          </span>
        </button>
        <button
          type="button"
          className="network-mobile-peek-close"
          aria-label="Clear selection"
          onClick={onClearSelection}
        >
          <X size={15} aria-hidden />
        </button>
      </div>

      <div className="network-mobile-peek-foot">
        <span className="network-mobile-peek-stats">{stats}</span>
        <div className="network-mobile-peek-actions">
          {primaryAction}
          <Button
            ref={detailsButtonRef}
            type="button"
            variant="secondary"
            size="sm"
            onClick={(e) => onOpenDetails(e.currentTarget)}
          >
            Details
          </Button>
        </div>
      </div>
    </section>
  );
}
