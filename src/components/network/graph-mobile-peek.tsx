"use client";

import { Avatar, Badge, Banner, Button, Eyebrow, Input, Text } from "@hypercerts-org/ui-react";
import type { ReactNode, RefObject } from "react";
import { avatarOf } from "@/components/actor";
import { Evaluation, Focus, Search, X } from "@/components/icons";
import { GraphNodeKey } from "@/components/network/graph-canvas";
import type { GraphNode, GraphScopeMode } from "@/lib/network/graph-model";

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

/** Compact floating peek card shown above the dock when a node or connection is tapped. */
export function GraphMobilePeekCard({
  nodePeek,
  edgePeek,
  onClearSelection,
  onClearFocus,
  onFocusAccount,
  onOpenDetails,
}: {
  nodePeek: MobileNodePeek | null;
  edgePeek: MobileEdgePeek | null;
  onClearSelection: () => void;
  onClearFocus: () => void;
  onFocusAccount: (did: string) => void;
  onOpenDetails: (trigger: HTMLElement) => void;
}) {
  if (nodePeek) {
    return (
      <section
        className="network-mobile-peek frosted-hud"
        aria-label={`Selected account: ${nodePeek.node.displayName}`}
      >
        <div className="network-mobile-peek-head">
          <button
            type="button"
            className="network-mobile-peek-identity"
            onClick={(e) => onOpenDetails(e.currentTarget)}
          >
            <Avatar {...avatarOf(nodePeek.node)} size="sm" />
            <span className="network-mobile-peek-copy">
              <span className="network-mobile-peek-name">
                <span className="network-mobile-peek-name-text">{nodePeek.node.displayName}</span>
                {nodePeek.trusted && (
                  <Badge variant="success" icon={<Evaluation size={11} aria-hidden />}>
                    Trusted
                  </Badge>
                )}
              </span>
              <span className="network-mobile-peek-meta">
                {nodePeek.node.handle
                  ? `@${nodePeek.node.handle}`
                  : (nodePeek.hopLabel ?? "Account")}
              </span>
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
          <span className="network-mobile-peek-stats">
            {nodePeek.outDegree} given · {nodePeek.inDegree} received
            {nodePeek.mutualCount > 0 ? ` · ${nodePeek.mutualCount} mutual` : ""}
          </span>
          <div className="network-mobile-peek-actions">
            {nodePeek.isFocusedRoot ? (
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
            )}
            <Button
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

  if (!edgePeek) return null;

  return (
    <section
      className="network-mobile-peek frosted-hud"
      aria-label={`Selected connection: ${edgePeek.title}`}
    >
      <div className="network-mobile-peek-head">
        <button
          type="button"
          className="network-mobile-peek-identity"
          onClick={(e) => onOpenDetails(e.currentTarget)}
        >
          <span
            className={`network-swatch network-swatch-line ${edgePeek.toneClass}${edgePeek.dashed ? " network-swatch-dashed" : ""}`}
            aria-hidden
          />
          <span className="network-mobile-peek-copy">
            <span className="network-mobile-peek-name">
              <span className="network-mobile-peek-name-text">{edgePeek.title}</span>
            </span>
            <span className="network-mobile-peek-meta">{edgePeek.partiesLabel}</span>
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
        <span className="network-mobile-peek-stats">
          {edgePeek.note ? `“${edgePeek.note}”` : edgePeek.kindLabel}
        </span>
        <div className="network-mobile-peek-actions">
          <Button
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

/** Top-anchored frosted search sheet so the input stays above the mobile virtual keyboard. */
export function GraphMobileSearchSheet({
  inputRef,
  search,
  onSearchChange,
  searchMatches,
  quickJumpAccounts,
  onPickAccount,
  onClose,
}: {
  inputRef: RefObject<HTMLInputElement | null>;
  search: string;
  onSearchChange: (next: string) => void;
  searchMatches: readonly MobileSearchMatch[];
  quickJumpAccounts: readonly { node: GraphNode; count: number }[];
  onPickAccount: (did: string, outsideTrusted: boolean) => void;
  onClose: () => void;
}) {
  const trimmed = search.trim();
  const rows: MobileSearchMatch[] =
    trimmed.length > 0
      ? [...searchMatches]
      : quickJumpAccounts.map(({ node, count }) => ({
          node,
          connections: count,
          outsideTrusted: false,
        }));

  return (
    <section
      className="network-mobile-sheet network-mobile-sheet--top frosted-hud"
      aria-label="Search graph accounts"
    >
      <div className="network-mobile-search-bar">
        <Search size={16} className="network-search-icon" aria-hidden />
        <Input
          ref={inputRef}
          type="search"
          enterKeyHint="search"
          value={search}
          placeholder="Search accounts…"
          aria-label="Search accounts to explore connections"
          className="network-search-input"
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            if (trimmed.length > 0 && rows.length > 0) {
              onPickAccount(rows[0].node.did, rows[0].outsideTrusted);
            } else {
              e.currentTarget.blur();
            }
          }}
          onChange={(e) => onSearchChange(e.target.value)}
        />
        <button
          type="button"
          className="network-mobile-sheet-close"
          aria-label="Close search"
          onClick={onClose}
        >
          <X size={16} aria-hidden />
        </button>
      </div>

      <div className="network-mobile-sheet-scroll">
        {trimmed.length === 0 && rows.length > 0 && (
          <Text as="p" size="body-sm" tone="muted" className="network-mobile-sheet-sub">
            Quick jump
          </Text>
        )}
        {trimmed.length > 0 && rows.length === 0 ? (
          <p className="network-search-empty">No matching accounts</p>
        ) : rows.length > 0 ? (
          <ul className="network-mobile-result-list">
            {rows.map(({ node, connections, outsideTrusted }) => (
              <li key={node.did}>
                <button
                  type="button"
                  className="network-search-option"
                  onClick={() => onPickAccount(node.did, outsideTrusted)}
                >
                  <Avatar {...avatarOf(node)} size="sm" />
                  <span className="network-search-option-copy">
                    <span className="network-search-option-name">{node.displayName}</span>
                    <span className="network-search-option-handle">
                      {node.handle ? `@${node.handle}` : node.did}
                      {outsideTrusted ? " · Outside trusted" : ""}
                    </span>
                  </span>
                  <span className="network-search-option-count">{connections}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </section>
  );
}

export function GraphMobileLegendFooter({ onDone }: { onDone: () => void }) {
  return (
    <div className="network-mobile-sheet-foot">
      <GraphNodeKey className="network-mobile-legend" />
      <Button type="button" variant="primary" size="sm" onClick={onDone}>
        Done
      </Button>
    </div>
  );
}
export function GraphMobileFiltersBody({
  scope,
  onScopeChange,
  hasTrusted,
  selectedTrustedCount,
  totalTrustedCount,
  focusRootNode,
  onClearFocus,
  focusControlsGroup,
  connectionChipsBar,
  trustedEvaluatorsBody,
}: {
  scope: GraphScopeMode;
  onScopeChange: (next: GraphScopeMode) => void;
  hasTrusted: boolean;
  selectedTrustedCount: number;
  totalTrustedCount: number;
  focusRootNode: GraphNode | null;
  onClearFocus: () => void;
  focusControlsGroup: ReactNode;
  connectionChipsBar: ReactNode;
  trustedEvaluatorsBody: ReactNode;
}) {
  return (
    <div className="network-mobile-filters">
      {focusRootNode && (
        <div className="network-mobile-filter-section">
          <div className="network-mobile-filter-section-head">
            <h3 className="network-heading-eyebrow">
              <Eyebrow as="span">Focused on {focusRootNode.displayName}</Eyebrow>
            </h3>
            <Button type="button" variant="ghost" size="sm" onClick={onClearFocus}>
              Exit focus
            </Button>
          </div>
          {focusControlsGroup}
        </div>
      )}

      <div className="network-mobile-filter-section">
        <h3 className="network-heading-eyebrow">
          <Eyebrow as="span">Connection types</Eyebrow>
        </h3>
        {connectionChipsBar}
      </div>

      {hasTrusted && (
        <section className="network-mobile-filter-section" aria-label="Network scope">
          <h3 className="network-heading-eyebrow">
            <Eyebrow as="span">Network scope</Eyebrow>
          </h3>
          <div className="work-filter-switch">
            <button
              type="button"
              className="work-filter-option network-trusted-trigger"
              aria-pressed={scope === "trusted"}
              onClick={() => onScopeChange("trusted")}
            >
              <span>Trusted</span>
              <span className="network-trusted-count">
                {selectedTrustedCount === totalTrustedCount
                  ? totalTrustedCount
                  : `${selectedTrustedCount}/${totalTrustedCount}`}
              </span>
            </button>
            <button
              type="button"
              className="work-filter-option"
              aria-pressed={scope === "everyone"}
              onClick={() => onScopeChange("everyone")}
            >
              Everyone
            </button>
          </div>
          {scope === "trusted" ? (
            <div className="network-mobile-trusted-inline">{trustedEvaluatorsBody}</div>
          ) : (
            <Banner tone="warning" className="network-slim-banner">
              <span className="network-banner-inline">
                <span>Showing all public records, including unverified accounts.</span>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => onScopeChange("trusted")}
                >
                  Trusted only
                </Button>
              </span>
            </Banner>
          )}
        </section>
      )}
    </div>
  );
}
