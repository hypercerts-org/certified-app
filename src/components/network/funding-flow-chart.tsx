"use client";

// 3-column Sankey Flow (Gift size -> Confirmed by -> Destination) for /funding:
// - Filled Bezier ribbons matching exact source/target node heights (zero edge spillover)
// - Certified-only palette (--accent-pine verified, --accent-terracotta funding highlight)
// - Real HTML <button> overlays for keyboard, tap, and hover inspection
// - Pinned selection readout bar + /graph-aligned desktop & mobile fullscreen HUD

import { Button, Card, Heading, Text } from "@hypercerts-org/ui-react";
import { type RefObject, useEffect, useMemo, useRef, useState } from "react";
import { Empty } from "@/components/empty";
import { Funding, Maximize, SlidersHorizontal, X } from "@/components/icons";
import { formatCount, formatCurrency } from "@/lib/format";
import type { FlowLink, FlowNode } from "@/lib/network/funding-layout";

const SVG_W = 840;
const SVG_H = 472;
const PAD_TOP = 38;
const PAD_BOTTOM = 28;
const NODE_W = 14;
const LABEL_MIN_HEIGHT = 18;
const MAX_LABEL_CHARS = 26;
const MIN_NODE_H = 10;

const COL_X: Record<0 | 1 | 2, number> = { 0: 126, 1: 410, 2: 654 };

function clampLabel(text: string): string {
  return text.length > MAX_LABEL_CHARS ? `${text.slice(0, MAX_LABEL_CHARS - 1)}…` : text;
}

export function FundingFlowChart({
  nodes,
  links,
  total,
  currency,
  fullscreen,
  isMobileFullscreen,
  fullscreenButtonRef,
  summaryText,
  hasActiveFilters,
  onToggleFullscreen,
  onExitFullscreen,
  onOpenMobileFilters,
  onFilterProject,
}: {
  nodes: readonly FlowNode[];
  links: readonly FlowLink[];
  total: number;
  currency: string;
  fullscreen: boolean;
  isMobileFullscreen: boolean;
  fullscreenButtonRef: RefObject<HTMLButtonElement | null>;
  summaryText: string;
  hasActiveFilters?: boolean;
  onToggleFullscreen: () => void;
  onExitFullscreen: () => void;
  onOpenMobileFilters: () => void;
  onFilterProject: (uri: string) => void;
}) {
  const [activeId, setActiveId] = useState<string | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const mobileExitRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (isMobileFullscreen) {
      requestAnimationFrame(() => mobileExitRef.current?.focus());
    }
  }, [isMobileFullscreen]);

  const layout = useMemo(() => {
    const usableH = SVG_H - PAD_TOP - PAD_BOTTOM;
    const cols: Record<0 | 1 | 2, FlowNode[]> = { 0: [], 1: [], 2: [] };
    for (const node of nodes) cols[node.col].push(node);

    const positioned = new Map<
      string,
      FlowNode & { x: number; y: number; h: number; outOffset: number; inOffset: number }
    >();

    for (const colIdx of [0, 1, 2] as const) {
      const list = cols[colIdx];
      const gap = list.length > 1 ? Math.min(12, Math.max(6, 72 / list.length)) : 0;
      const totalGap = gap * Math.max(0, list.length - 1);
      const scaleH = Math.max(120, usableH - totalGap);
      const minTotal = list.length * MIN_NODE_H;
      const extraH = Math.max(0, scaleH - minTotal);
      let y = PAD_TOP;
      for (const node of list) {
        const h = MIN_NODE_H + (total > 0 ? (node.total / total) * extraH : 0);
        positioned.set(node.id, {
          ...node,
          x: COL_X[colIdx],
          y,
          h,
          outOffset: 0,
          inOffset: 0,
        });
        y += h + gap;
      }
    }

    // Order links by destination y so ribbons cross minimally and align flush to node bounds.
    const sortedLinks = [...links].sort((a, b) => {
      const sa = positioned.get(a.source)?.y ?? 0;
      const sb = positioned.get(b.source)?.y ?? 0;
      if (sa !== sb) return sa - sb;
      return (positioned.get(a.target)?.y ?? 0) - (positioned.get(b.target)?.y ?? 0);
    });

    const paths = sortedLinks.flatMap((link) => {
      const src = positioned.get(link.source);
      const dst = positioned.get(link.target);
      if (!src || !dst) return [];
      const sh = src.total > 0 ? (link.total / src.total) * src.h : 0;
      const dh = dst.total > 0 ? (link.total / dst.total) * dst.h : 0;
      const y0Top = src.y + src.outOffset;
      const y0Bot = y0Top + Math.max(1.5, sh);
      const y1Top = dst.y + dst.inOffset;
      const y1Bot = y1Top + Math.max(1.5, dh);
      src.outOffset += sh;
      dst.inOffset += dh;

      const x0 = src.x + NODE_W;
      const x1 = dst.x;
      const mx = (x0 + x1) / 2;
      const d = `M ${x0} ${y0Top} C ${mx} ${y0Top}, ${mx} ${y1Top}, ${x1} ${y1Top} L ${x1} ${y1Bot} C ${mx} ${y1Bot}, ${mx} ${y0Bot}, ${x0} ${y0Bot} Z`;
      return [{ ...link, d }];
    });

    return { positioned: [...positioned.values()], paths };
  }, [nodes, links, total]);

  if (nodes.length === 0) {
    return (
      <Empty
        icon={Funding}
        title="Not enough receipts to draw a flow"
        description="Try widening the time range or enabling more confirmation sources."
      />
    );
  }

  const focusedId = hoveredId ?? activeId;
  const focusedNode = focusedId
    ? (layout.positioned.find((n) => n.id === focusedId) ?? null)
    : null;
  const pinnedNode = activeId ? (layout.positioned.find((n) => n.id === activeId) ?? null) : null;

  return (
    <Card variant="panel" className="network-chart-card network-flow-card">
      {/* Mobile fullscreen frosted top HUD reusing /graph's .frosted-hud & .network-mobile-pill */}
      {isMobileFullscreen && (
        <div className="network-mobile-top">
          <button
            type="button"
            className="network-mobile-pill network-mobile-status-pill frosted-hud"
            aria-label={`Open funding filters (${summaryText})`}
            onClick={onOpenMobileFilters}
          >
            <span className="network-mobile-dock-icon-wrap">
              <SlidersHorizontal size={14} aria-hidden />
              {hasActiveFilters && <span className="network-mobile-dock-dot" aria-hidden />}
            </span>
            <span className="network-mobile-pill-label">{summaryText}</span>
          </button>
          <button
            ref={mobileExitRef}
            type="button"
            className="network-mobile-exit frosted-hud"
            aria-label="Exit fullscreen"
            onClick={onExitFullscreen}
          >
            <X size={18} aria-hidden />
          </button>
        </div>
      )}

      {!fullscreen && (
        <div className="network-flow-head">
          <div className="network-chart-head">
            <Heading level={2} size="heading">
              Funding flow
            </Heading>
            <Text size="body-sm" tone="muted">
              From gift size through who confirmed the receipt to where funding went.
            </Text>
          </div>
          <div className="projects-map-control-group">
            <button
              ref={fullscreenButtonRef}
              type="button"
              className="projects-map-control-btn"
              aria-label="Fullscreen flow"
              title="Fullscreen"
              onClick={onToggleFullscreen}
            >
              <Maximize size={16} aria-hidden />
            </button>
          </div>
        </div>
      )}

      {/* Fixed-height docked readout bar: Filter CTA stays pinned to activeId so it never vanishes on mouse-out */}
      <div className="network-chart-readout" aria-live="polite">
        {focusedNode ? (
          <div className="network-chart-readout-active">
            <span className="network-chart-readout-copy">
              <strong>{focusedNode.label}</strong>:{" "}
              <span>
                {formatCurrency(focusedNode.total, currency, { wholeAboveThousand: true })}
              </span>{" "}
              ({Math.round(focusedNode.share * 100)}%) across{" "}
              {formatCount(focusedNode.count, "receipt", "receipts")}
            </span>
            {pinnedNode?.filterProjectUri && (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  const uri = pinnedNode.filterProjectUri;
                  if (uri) onFilterProject(uri);
                }}
              >
                Filter receipts
              </Button>
            )}
          </div>
        ) : (
          <Text as="span" size="body-sm" tone="muted">
            Select any band to inspect its volume and filter receipts.
          </Text>
        )}
      </div>

      <Text
        as="p"
        size="micro"
        tone="muted"
        className="network-funding-phone-only network-flow-hint"
      >
        Swipe horizontally to trace all three columns.
      </Text>

      <div className="network-sankey-scroll">
        <div className="network-sankey-stage">
          <svg viewBox={`0 0 ${SVG_W} ${SVG_H}`} className="network-sankey-svg" aria-hidden="true">
            <text
              x={COL_X[0] + NODE_W}
              y={20}
              textAnchor="end"
              className="network-sankey-col-label"
            >
              Gift size
            </text>
            <text
              x={COL_X[1] + NODE_W / 2}
              y={20}
              textAnchor="middle"
              className="network-sankey-col-label"
            >
              Confirmed by
            </text>
            <text x={COL_X[2]} y={20} textAnchor="start" className="network-sankey-col-label">
              Destination
            </text>

            {layout.paths.map((p) => {
              const highlighted =
                focusedId !== null && (p.source === focusedId || p.target === focusedId);
              const dimmed = focusedId !== null && !highlighted;
              return (
                <path
                  key={`${p.source}->${p.target}`}
                  d={p.d}
                  className="network-sankey-link"
                  data-highlighted={highlighted || undefined}
                  data-dimmed={dimmed || undefined}
                />
              );
            })}

            {layout.positioned.map((node) => {
              const active = focusedId === node.id;
              const dimmed = focusedId !== null && !active;
              const isMid = node.col === 1;
              const labelX =
                node.col === 0 ? node.x - 10 : isMid ? node.x + NODE_W / 2 : node.x + NODE_W + 10;
              const anchor = node.col === 0 ? "end" : isMid ? "middle" : "start";
              const labelY = node.y + node.h / 2;
              const shortLabel = clampLabel(node.label);
              const amountText = formatCurrency(node.total, currency, { compact: true });
              const showAmount = !isMid && node.h >= LABEL_MIN_HEIGHT;

              return (
                <g
                  key={node.id}
                  className="network-sankey-node"
                  data-tone={node.tone}
                  data-active={active || undefined}
                  data-dimmed={dimmed || undefined}
                >
                  <rect
                    x={node.x}
                    y={node.y}
                    width={NODE_W}
                    height={node.h}
                    rx={3}
                    className="network-sankey-rect"
                  />
                  <text
                    x={labelX}
                    y={showAmount ? labelY - 5 : labelY}
                    textAnchor={anchor}
                    dominantBaseline="middle"
                    className={
                      isMid
                        ? "network-sankey-label network-sankey-label-halo"
                        : "network-sankey-label"
                    }
                  >
                    {shortLabel}
                  </text>
                  {showAmount && (
                    <text
                      x={labelX}
                      y={labelY + 9}
                      textAnchor={anchor}
                      dominantBaseline="middle"
                      className="network-sankey-sublabel"
                    >
                      {amountText}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>

          {/* Accessible HTML buttons overlaid over every Sankey node */}
          <div className="network-sankey-hitlayer">
            {layout.positioned.map((node) => {
              const selected = activeId === node.id;
              const isMidCol = node.col === 1;
              const amountText = formatCurrency(node.total, currency, { wholeAboveThousand: true });
              const hitX = node.col === 0 ? 0 : isMidCol ? node.x - 64 : node.x - 4;
              const hitW =
                node.col === 0 ? node.x + NODE_W + 4 : isMidCol ? NODE_W + 128 : SVG_W - node.x + 4;
              return (
                <button
                  key={node.id}
                  type="button"
                  className="network-sankey-hit"
                  aria-pressed={selected}
                  aria-label={`${node.label}: ${amountText}, ${Math.round(node.share * 100)}% across ${formatCount(node.count, "receipt", "receipts")}`}
                  style={{
                    left: `${(hitX / SVG_W) * 100}%`,
                    top: `${(node.y / SVG_H) * 100}%`,
                    width: `${(hitW / SVG_W) * 100}%`,
                    height: `${(Math.max(node.h, LABEL_MIN_HEIGHT) / SVG_H) * 100}%`,
                  }}
                  onMouseEnter={() => setHoveredId(node.id)}
                  onMouseLeave={() => setHoveredId(null)}
                  onFocus={() => setHoveredId(node.id)}
                  onBlur={() => setHoveredId(null)}
                  onClick={() => setActiveId((prev) => (prev === node.id ? null : node.id))}
                />
              );
            })}
          </div>
        </div>
      </div>
    </Card>
  );
}
