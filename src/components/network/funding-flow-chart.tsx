"use client";

// 3-column Sankey Flow (Gift size -> Confirmed by -> Destination) for /funding:
// - Certified-only palette (--accent-pine verified, --accent-terracotta funding highlight)
// - Middle-column label halos prevent ribbon collisions
// - Real HTML <button> overlays for keyboard, tap, and hover inspection (zero SVG a11y hacks)
// - Docked selection readout bar + /graph-aligned desktop & mobile fullscreen HUD

import { Button, Card, Heading, Text } from "@hypercerts-org/ui-react";
import { type RefObject, useMemo, useState } from "react";
import { Empty } from "@/components/empty";
import { Funding, Maximize, Minimize, SlidersHorizontal, X } from "@/components/icons";
import { formatCount, formatCurrency } from "@/lib/format";
import type { FlowLink, FlowNode } from "@/lib/network/funding-layout";

const SVG_W = 920;
const SVG_H = 460;
const PAD_TOP = 38;
const PAD_BOTTOM = 18;
const NODE_W = 14;
const LABEL_MIN_HEIGHT = 18;
const MAX_LABEL_CHARS = 26;
const MIN_NODE_H = 8;

const COL_X: Record<0 | 1 | 2, number> = { 0: 196, 1: 453, 2: 686 };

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
  onToggleFullscreen: () => void;
  onExitFullscreen: () => void;
  onOpenMobileFilters: () => void;
  onFilterProject: (uri: string) => void;
}) {
  const [activeId, setActiveId] = useState<string | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);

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
      // Allocate minimum readable height per node first, then distribute remaining space proportionally.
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

    const sortedLinks = [...links].sort((a, b) => b.total - a.total);
    const paths = sortedLinks.flatMap((link) => {
      const src = positioned.get(link.source);
      const dst = positioned.get(link.target);
      if (!src || !dst) return [];
      const sh = Math.max(2, src.total > 0 ? (link.total / src.total) * src.h : 2);
      const dh = Math.max(2, dst.total > 0 ? (link.total / dst.total) * dst.h : 2);
      const y0 = src.y + src.outOffset + sh / 2;
      const y1 = dst.y + dst.inOffset + dh / 2;
      src.outOffset += sh;
      dst.inOffset += dh;

      const x0 = src.x + NODE_W;
      const x1 = dst.x;
      const mx = (x0 + x1) / 2;
      const d = `M ${x0} ${y0} C ${mx} ${y0}, ${mx} ${y1}, ${x1} ${y1}`;
      return [{ ...link, d, strokeWidth: Math.max(2, (sh + dh) / 2) }];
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

  return (
    <Card variant="panel" className="network-chart-card network-flow-card">
      {/* Mobile fullscreen frosted top HUD matching /graph */}
      {isMobileFullscreen && (
        <div className="network-mobile-top network-funding-mobile-top">
          <button
            type="button"
            className="network-mobile-status-pill network-funding-mobile-pill"
            onClick={onOpenMobileFilters}
          >
            <SlidersHorizontal size={14} aria-hidden />
            <span className="network-mobile-status-text">{summaryText}</span>
          </button>
          <button
            type="button"
            className="network-mobile-exit network-funding-mobile-exit"
            aria-label="Exit fullscreen"
            onClick={onExitFullscreen}
          >
            <X size={18} aria-hidden />
          </button>
        </div>
      )}

      {!isMobileFullscreen && (
        <div className="network-flow-head">
          <div className="network-chart-head">
            <Heading level={2} size="heading">
              Funding flow
            </Heading>
            <Text size="body-sm" tone="muted">
              From gift size through who confirmed the receipt to where funding went.
            </Text>
          </div>
          <button
            ref={fullscreenButtonRef}
            type="button"
            className="projects-map-control-btn"
            aria-label={fullscreen ? "Exit fullscreen" : "Fullscreen flow"}
            title={fullscreen ? "Exit fullscreen (Esc)" : "Fullscreen"}
            onClick={onToggleFullscreen}
          >
            {fullscreen ? <Minimize size={16} aria-hidden /> : <Maximize size={16} aria-hidden />}
          </button>
        </div>
      )}

      {/* Fixed-height docked readout bar (mouse, keyboard, and touch) */}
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
            {focusedNode.filterProjectUri && (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  const uri = focusedNode.filterProjectUri;
                  if (uri) onFilterProject(uri);
                }}
              >
                Filter receipts
              </Button>
            )}
          </div>
        ) : (
          <Text as="span" size="body-sm" tone="muted">
            Select or focus any band to inspect its volume, share, and connected paths.
          </Text>
        )}
      </div>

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
                  strokeWidth={p.strokeWidth}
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
              const labelY = isMid ? node.y + node.h / 2 : node.y + node.h / 2;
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

          {/* Real accessible HTML buttons overlaid over every Sankey node */}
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
