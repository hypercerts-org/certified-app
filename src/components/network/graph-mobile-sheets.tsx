"use client";

// The graph's search and filter sheets on phones.

import { Button, Eyebrow, Input, Text } from "@hypercerts-org/ui-react";
import { Search, X } from "@hypercerts-org/ui-react/icons";
import type { ReactNode, RefObject } from "react";
import { GraphNodeKey } from "@/components/network/graph-canvas";
import {
  EveryoneWarningBanner,
  type MobileSearchMatch,
  SearchOptionContent,
} from "@/components/network/graph-mobile-peek";
import type { GraphNode, GraphScopeMode } from "@/lib/network/graph-model";
import type { Did } from "@/lib/records/identifiers";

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
  onPickAccount: (did: Did, outsideTrusted: boolean) => void;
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
      className="network-mobile-sheet network-mobile-sheet--top frosted-hud frosted-hud--panel"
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
                  <SearchOptionContent
                    node={node}
                    connections={connections}
                    outsideTrusted={outsideTrusted}
                  />
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </section>
  );
}

/** Footer for the Filters sheet showing the shared Person/Organization key and Done button. */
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

/** Filters body combining focus controls, connection types, and network scope. */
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
        <section className="network-mobile-filter-section" aria-label="Focused account">
          <div className="network-mobile-filter-section-head">
            <h3 className="network-heading-eyebrow">
              <Eyebrow as="span">Focused on {focusRootNode.displayName}</Eyebrow>
            </h3>
            <Button type="button" variant="ghost" size="sm" onClick={onClearFocus}>
              Exit focus
            </Button>
          </div>
          {focusControlsGroup}
        </section>
      )}

      <section className="network-mobile-filter-section" aria-label="Connection types">
        <h3 className="network-heading-eyebrow">
          <Eyebrow as="span">Connection types</Eyebrow>
        </h3>
        {connectionChipsBar}
      </section>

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
            <EveryoneWarningBanner onSelectTrusted={() => onScopeChange("trusted")} />
          )}
        </section>
      )}
    </div>
  );
}
