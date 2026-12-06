"use client";

// Zero-dependency SVG/HTML data visualizations for /funding:
// - FundingTreemap (squarified project funding mosaic)
// - FundingSparkline (compact daily activity sparkline for project inspector)
// - FundingSankey (3-column flow: Gift size -> Recorded by -> Top projects)
// - FundingTimeline (daily bars + cumulative funding line with hover tooltip)

import { Text } from "@hypercerts-org/ui-react";
import { useMemo, useState } from "react";
import { formatCount } from "@/lib/format";
import {
  type FlowLink,
  type FlowNode,
  type ProjectFundingAggregate,
  squarifyTreemap,
  type TimelinePoint,
} from "@/lib/network/funding-model";

export function formatCurrencyAmount(value: number, currency: string): string {
  if (!Number.isFinite(value)) return "0";
  if (currency && currency !== "ALL" && /^[A-Z]{3}$/.test(currency)) {
    try {
      return new Intl.NumberFormat("en", {
        style: "currency",
        currency,
        maximumFractionDigits: value >= 1000 ? 0 : 2,
      }).format(value);
    } catch {
      // Fall back to ticker format below.
    }
  }
  const num = new Intl.NumberFormat("en", {
    maximumFractionDigits: value >= 100 ? 0 : 2,
  }).format(value);
  return currency && currency !== "ALL" ? `${num} ${currency}` : num;
}

export function FundingSparkline({ values }: { values: readonly number[] }) {
  if (values.length < 2) return null;
  const width = 220;
  const height = 44;
  const max = Math.max(1, ...values);
  const stepX = width / (values.length - 1);
  const points = values.map((v, i) => {
    const x = i * stepX;
    const y = height - 4 - (v / max) * (height - 10);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const area = `0,${height} ${points.join(" ")} ${width},${height}`;

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="network-sparkline"
      role="img"
      aria-label="Daily funding activity trend"
    >
      <polygon points={area} className="network-sparkline-area" />
      <polyline points={points.join(" ")} className="network-sparkline-line" />
    </svg>
  );
}

export function FundingTreemap({
  projects,
  currency,
  selectedUri,
  onSelect,
}: {
  projects: readonly ProjectFundingAggregate[];
  currency: string;
  selectedUri: string | null;
  onSelect: (uri: string) => void;
}) {
  const top = useMemo(() => projects.slice(0, 24), [projects]);
  const rects = useMemo(
    () =>
      squarifyTreemap(
        top.map((project) => ({ item: project, value: project.total })),
        100,
        100,
      ),
    [top],
  );

  return (
    <ul className="network-treemap" aria-label="Funded projects proportional mosaic">
      {rects.map((rect) => {
        const { item } = rect;
        const selected = selectedUri === item.uri;
        const compact = rect.w < 14 || rect.h < 14;
        return (
          <li
            key={item.uri}
            className="network-treemap-cell"
            style={{
              left: `${rect.x}%`,
              top: `${rect.y}%`,
              width: `${rect.w}%`,
              height: `${rect.h}%`,
            }}
          >
            <button
              type="button"
              className="network-treemap-tile"
              data-selected={selected || undefined}
              data-compact={compact || undefined}
              title={`${item.title} — ${formatCurrencyAmount(item.total, currency)} (${formatCount(item.gifts)} gifts)`}
              onClick={() => onSelect(item.uri)}
            >
              {item.imageUrl && (
                // biome-ignore lint/performance/noImgElement: indexed project covers come from external PDS CDNs
                <img src={item.imageUrl} alt="" loading="lazy" className="network-treemap-bg" />
              )}
              <span className="network-treemap-scrim" aria-hidden />
              {!compact && (
                <span className="network-treemap-label">
                  <span className="network-treemap-title">{item.title}</span>
                  <span className="network-treemap-amount">
                    {formatCurrencyAmount(item.total, currency)}
                  </span>
                </span>
              )}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

export function FundingSankey({
  nodes,
  links,
  total,
  currency,
}: {
  nodes: readonly FlowNode[];
  links: readonly FlowLink[];
  total: number;
  currency: string;
}) {
  const [hoveredNode, setHoveredNode] = useState<string | null>(null);

  const layout = useMemo(() => {
    const W = 860;
    const H = 440;
    const padTop = 34;
    const padBottom = 16;
    const nodeW = 14;
    const colX: Record<0 | 1 | 2, number> = { 0: 150, 1: 420, 2: 670 };
    const usableH = H - padTop - padBottom;

    const cols: Record<0 | 1 | 2, FlowNode[]> = { 0: [], 1: [], 2: [] };
    for (const node of nodes) cols[node.col].push(node);

    const positioned = new Map<
      string,
      FlowNode & { x: number; y: number; h: number; outOffset: number; inOffset: number }
    >();

    for (const colIdx of [0, 1, 2] as const) {
      const list = cols[colIdx];
      const gap = list.length > 1 ? Math.min(10, Math.max(4, 60 / list.length)) : 0;
      const totalGap = gap * Math.max(0, list.length - 1);
      const scaleH = Math.max(100, usableH - totalGap);
      let y = padTop;
      for (const node of list) {
        const h = Math.max(4, total > 0 ? (node.total / total) * scaleH : 4);
        positioned.set(node.id, {
          ...node,
          x: colX[colIdx],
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
      const sh = Math.max(1.5, src.total > 0 ? (link.total / src.total) * src.h : 1.5);
      const dh = Math.max(1.5, dst.total > 0 ? (link.total / dst.total) * dst.h : 1.5);
      const y0 = src.y + src.outOffset + sh / 2;
      const y1 = dst.y + dst.inOffset + dh / 2;
      src.outOffset += sh;
      dst.inOffset += dh;

      const x0 = src.x + nodeW;
      const x1 = dst.x;
      const mx = (x0 + x1) / 2;
      const d = `M ${x0} ${y0} C ${mx} ${y0}, ${mx} ${y1}, ${x1} ${y1}`;
      return [{ ...link, d, strokeWidth: Math.max(1.5, (sh + dh) / 2) }];
    });

    return { W, H, nodeW, colX, positioned: [...positioned.values()], paths };
  }, [nodes, links, total]);

  const colHeaders = [
    { col: 0 as const, label: "Gift size", x: layout.colX[0] },
    { col: 1 as const, label: "Recorded by", x: layout.colX[1] },
    { col: 2 as const, label: "Destination", x: layout.colX[2] },
  ];

  return (
    <div className="network-sankey-wrap">
      <svg
        viewBox={`0 0 ${layout.W} ${layout.H}`}
        className="network-sankey-svg"
        role="img"
        aria-label="Funding flow from gift size through recorder to funded projects"
      >
        {colHeaders.map((h) => (
          <text key={h.col} x={h.x} y={18} className="network-sankey-col-label">
            {h.label}
          </text>
        ))}

        {layout.paths.map((p) => {
          const highlighted =
            hoveredNode !== null && (p.source === hoveredNode || p.target === hoveredNode);
          const dimmed = hoveredNode !== null && !highlighted;
          return (
            <path
              key={`${p.source}->${p.target}`}
              d={p.d}
              strokeWidth={p.strokeWidth}
              className="network-sankey-link"
              data-highlighted={highlighted || undefined}
              data-dimmed={dimmed || undefined}
            >
              <title>{formatCurrencyAmount(p.total, currency)}</title>
            </path>
          );
        })}

        {layout.positioned.map((node) => {
          const active = hoveredNode === node.id;
          const labelX = node.col === 0 ? node.x - 8 : node.x + layout.nodeW + 8;
          const anchor = node.col === 0 ? "end" : "start";
          const shortLabel = node.label.length > 24 ? `${node.label.slice(0, 22)}…` : node.label;
          return (
            // biome-ignore lint/a11y/noStaticElementInteractions: SVG chart hover highlights connected Sankey paths
            <g
              key={node.id}
              className="network-sankey-node"
              data-col={node.col}
              data-active={active || undefined}
              onMouseEnter={() => setHoveredNode(node.id)}
              onMouseLeave={() => setHoveredNode(null)}
            >
              <rect
                x={node.x}
                y={node.y}
                width={layout.nodeW}
                height={node.h}
                rx={3}
                className="network-sankey-rect"
              />
              {node.h >= 12 && (
                <text
                  x={labelX}
                  y={node.y + node.h / 2}
                  textAnchor={anchor}
                  dominantBaseline="middle"
                  className="network-sankey-label"
                >
                  {shortLabel}
                </text>
              )}
              <title>
                {node.label}: {formatCurrencyAmount(node.total, currency)}
              </title>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export function FundingTimeline({
  points,
  currency,
}: {
  points: readonly TimelinePoint[];
  currency: string;
}) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  if (points.length === 0) {
    return (
      <Text size="body-sm" tone="muted">
        No dated receipts in this selection.
      </Text>
    );
  }

  const W = 820;
  const H = 290;
  const padL = 58;
  const padR = 16;
  const padT = 18;
  const padB = 34;
  const innerW = W - padL - padR;
  const innerH = H - padT - padB;

  const maxDaily = Math.max(1, ...points.map((p) => p.total));
  const maxCum = Math.max(1, points[points.length - 1]?.cumulative ?? 1);
  const barStep = innerW / points.length;
  const barW = Math.max(2, Math.min(24, barStep * 0.72));

  const cumPath = points
    .map((p, i) => {
      const x = padL + i * barStep + barStep / 2;
      const y = padT + innerH - (p.cumulative / maxCum) * innerH;
      return `${i === 0 ? "M" : "L"} ${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(" ");

  const hovered = hoveredIdx !== null ? points[hoveredIdx] : null;
  const labelIndices =
    points.length <= 6
      ? points.map((_, i) => i)
      : [0, Math.floor(points.length / 3), Math.floor((points.length * 2) / 3), points.length - 1];

  return (
    <div className="network-timeline-wrap">
      <div className="network-timeline-readout" aria-live="polite">
        {hovered ? (
          <>
            <strong>{hovered.label}</strong> ({hovered.day}):{" "}
            <span>{formatCurrencyAmount(hovered.total, currency)}</span> across{" "}
            <span>{formatCount(hovered.gifts)}</span> {hovered.gifts === 1 ? "receipt" : "receipts"}{" "}
            · Cumulative <span>{formatCurrencyAmount(hovered.cumulative, currency)}</span>
          </>
        ) : (
          <Text as="span" size="body-sm" tone="muted">
            Hover a bar to inspect daily volume and cumulative funding ({points.length} active{" "}
            {points.length === 1 ? "day" : "days"}).
          </Text>
        )}
      </div>

      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="network-timeline-svg"
        role="img"
        aria-label="Daily funding volume and cumulative total over time"
      >
        {[0, 0.5, 1].map((frac) => {
          const y = padT + innerH * (1 - frac);
          return (
            <g key={frac}>
              <line x1={padL} x2={W - padR} y1={y} y2={y} className="network-chart-grid" />
              <text x={padL - 8} y={y + 4} textAnchor="end" className="network-chart-axis">
                {formatCurrencyAmount(maxDaily * frac, currency)}
              </text>
            </g>
          );
        })}

        {points.map((p, i) => {
          const x = padL + i * barStep + (barStep - barW) / 2;
          const h = Math.max(2, (p.total / maxDaily) * innerH);
          const y = padT + innerH - h;
          return (
            // biome-ignore lint/a11y/noStaticElementInteractions: SVG bar hover updates the live readout above the chart
            <rect
              key={p.day}
              x={x}
              y={y}
              width={barW}
              height={h}
              rx={2}
              className="network-timeline-bar"
              data-hovered={hoveredIdx === i || undefined}
              onMouseEnter={() => setHoveredIdx(i)}
              onMouseLeave={() => setHoveredIdx(null)}
            />
          );
        })}

        {points.length > 1 && <path d={cumPath} className="network-timeline-cum-line" />}

        {labelIndices.map((idx) => {
          const p = points[idx];
          if (!p) return null;
          const x = padL + idx * barStep + barStep / 2;
          return (
            <text key={p.day} x={x} y={H - 10} textAnchor="middle" className="network-chart-axis">
              {p.label}
            </text>
          );
        })}
      </svg>
    </div>
  );
}
