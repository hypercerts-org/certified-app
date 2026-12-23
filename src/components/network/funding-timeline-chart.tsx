"use client";

// Auto-binned dual-axis Timeline chart for /funding:
// - Daily / Weekly / Monthly volume bars (left Y-axis, terracotta) + Cumulative line (right Y-axis, pine)
// - Generous left/right axis margins with compact currency ticks so labels never clip
// - Real HTML <button> bar columns for keyboard, tap, and hover inspection

import { Card, Heading, Text } from "@hypercerts-org/ui-react";
import { useState } from "react";
import { Empty } from "@/components/empty";
import { Funding } from "@/components/icons";
import { formatCount, formatCurrency } from "@/lib/format";
import type { TimelineGranularity, TimelineSeries } from "@/lib/network/funding-types";

const SVG_W = 880;
const SVG_H = 300;
const PAD_L = 78;
const PAD_R = 78;
const PAD_T = 20;
const PAD_B = 36;
const INNER_W = SVG_W - PAD_L - PAD_R;
const INNER_H = SVG_H - PAD_T - PAD_B;
const MAX_X_TICKS = 5;

const NICE_STEPS = [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10] as const;

/** Snaps a positive axis maximum up to a clean human-readable ceiling so midpoints divide cleanly. */
function niceCeiling(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 1;
  const exp = Math.floor(Math.log10(value));
  const base = 10 ** exp;
  const ratio = value / base;
  const step = NICE_STEPS.find((s) => s >= ratio - 1e-9) ?? 10;
  return step * base;
}

const GRANULARITY_LABEL: Record<TimelineGranularity, string> = {
  day: "Daily volume",
  week: "Weekly volume",
  month: "Monthly volume",
};

export function FundingTimelineChart({
  series,
  currency,
}: {
  series: TimelineSeries;
  currency: string;
}) {
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const { points, granularity } = series;

  if (points.length === 0) {
    return (
      <Empty
        icon={Funding}
        title="No dated receipts in this selection"
        description="Try widening the time range or enabling more confirmation sources."
      />
    );
  }

  const rawMaxPeriod = Math.max(0, ...points.map((p) => p.total));
  const maxPeriod = rawMaxPeriod > 0 ? niceCeiling(rawMaxPeriod) : 1;
  const rawMaxCum = Math.max(0, points[points.length - 1]?.cumulative ?? 0);
  const maxCum = rawMaxCum > 0 ? niceCeiling(rawMaxCum) : 1;
  const stepX = INNER_W / points.length;
  const barW = Math.max(3, Math.min(28, stepX * 0.68));

  const cumPath = points
    .map((p, i) => {
      const x = PAD_L + i * stepX + stepX / 2;
      const y = PAD_T + INNER_H - (p.cumulative / maxCum) * INNER_H;
      return `${i === 0 ? "M" : "L"} ${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(" ");

  const tickIndices =
    points.length <= MAX_X_TICKS
      ? points.map((_, i) => i)
      : Array.from({ length: MAX_X_TICKS }, (_, slot) =>
          Math.round((slot * (points.length - 1)) / (MAX_X_TICKS - 1)),
        );

  const focusedKey = hoveredKey ?? activeKey;
  const focusedIdx = focusedKey !== null ? points.findIndex((p) => p.key === focusedKey) : -1;
  const focused = focusedIdx >= 0 ? (points[focusedIdx] ?? null) : null;
  const periodLabel = GRANULARITY_LABEL[granularity];

  return (
    <Card variant="panel" className="network-chart-card">
      <div className="network-timeline-head">
        <div className="network-chart-head">
          <Heading level={2} size="heading">
            Funding over time
          </Heading>
          <Text size="body-sm" tone="muted">
            {periodLabel} (left axis) and cumulative total (right axis) in {currency}.
          </Text>
        </div>

        <div className="network-timeline-legend" aria-hidden="true">
          <span className="network-legend-item">
            <span className="network-legend-bar" />
            <span>{periodLabel}</span>
          </span>
          <span className="network-legend-item">
            <span className="network-legend-line" />
            <span>Cumulative</span>
          </span>
        </div>
      </div>

      <div className="network-chart-readout" aria-live="polite">
        {focused ? (
          <span className="network-chart-readout-copy">
            <strong>{focused.fullLabel}</strong>:{" "}
            <span>{formatCurrency(focused.total, currency, { wholeAboveThousand: true })}</span>{" "}
            across {formatCount(focused.gifts, "receipt", "receipts")} · Cumulative{" "}
            <span>
              {formatCurrency(focused.cumulative, currency, { wholeAboveThousand: true })}
            </span>
          </span>
        ) : (
          <Text as="span" size="body-sm" tone="muted">
            Select or focus any period to inspect volume and cumulative total (
            {formatCount(points.length, "period", "periods")}).
          </Text>
        )}
      </div>

      <div className="network-timeline-scroll">
        <div className="network-timeline-stage">
          <svg
            viewBox={`0 0 ${SVG_W} ${SVG_H}`}
            className="network-timeline-svg"
            aria-hidden="true"
          >
            {[0, 0.5, 1].map((frac) => {
              const y = PAD_T + INNER_H * (1 - frac);
              return (
                <g key={frac}>
                  <line
                    x1={PAD_L}
                    x2={SVG_W - PAD_R}
                    y1={y}
                    y2={y}
                    className="network-chart-grid"
                  />
                  <text
                    x={PAD_L - 10}
                    y={y + 4}
                    textAnchor="end"
                    className="network-chart-axis network-chart-axis-left"
                  >
                    {formatCurrency(maxPeriod * frac, currency, { compact: true })}
                  </text>
                  <text
                    x={SVG_W - PAD_R + 10}
                    y={y + 4}
                    textAnchor="start"
                    className="network-chart-axis network-chart-axis-right"
                  >
                    {formatCurrency(maxCum * frac, currency, { compact: true })}
                  </text>
                </g>
              );
            })}

            {points.map((p, i) => {
              const x = PAD_L + i * stepX + (stepX - barW) / 2;
              const rawH = (p.total / maxPeriod) * INNER_H;
              if (rawH <= 0) return null;
              const h = Math.max(2, rawH);
              const y = PAD_T + INNER_H - h;
              return (
                <rect
                  key={p.key}
                  x={x}
                  y={y}
                  width={barW}
                  height={h}
                  rx={2}
                  className="network-timeline-bar"
                  data-active={focusedIdx === i || undefined}
                />
              );
            })}

            {points.length > 1 && <path d={cumPath} className="network-timeline-cum-line" />}

            {focused && focusedIdx >= 0 && (
              <circle
                cx={PAD_L + focusedIdx * stepX + stepX / 2}
                cy={PAD_T + INNER_H - (focused.cumulative / maxCum) * INNER_H}
                r={4.5}
                className="network-timeline-dot"
              />
            )}

            {tickIndices.map((idx) => {
              const p = points[idx];
              if (!p) return null;
              const x = PAD_L + idx * stepX + stepX / 2;
              return (
                <text
                  key={p.key}
                  x={x}
                  y={SVG_H - 10}
                  textAnchor="middle"
                  className="network-chart-axis"
                >
                  {p.label}
                </text>
              );
            })}
          </svg>

          {/* Accessible HTML column buttons over the plot area */}
          <div
            className="network-timeline-hitlayer"
            style={{
              left: `${(PAD_L / SVG_W) * 100}%`,
              top: `${(PAD_T / SVG_H) * 100}%`,
              width: `${(INNER_W / SVG_W) * 100}%`,
              height: `${(INNER_H / SVG_H) * 100}%`,
            }}
          >
            {points.map((p) => {
              const vol = formatCurrency(p.total, currency, { wholeAboveThousand: true });
              const cum = formatCurrency(p.cumulative, currency, { wholeAboveThousand: true });
              return (
                <button
                  key={p.key}
                  type="button"
                  className="network-timeline-hit"
                  aria-pressed={activeKey === p.key}
                  aria-label={`${p.fullLabel}: ${vol} across ${formatCount(p.gifts, "receipt", "receipts")}, cumulative ${cum}`}
                  onMouseEnter={() => setHoveredKey(p.key)}
                  onMouseLeave={() => setHoveredKey(null)}
                  onFocus={() => setHoveredKey(p.key)}
                  onBlur={() => setHoveredKey(null)}
                  onClick={() => setActiveKey((prev) => (prev === p.key ? null : p.key))}
                />
              );
            })}
          </div>
        </div>
      </div>
    </Card>
  );
}
