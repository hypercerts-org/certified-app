"use client";

// Calm, on-brand loading plate shown inside <Suspense> fallbacks for network-wide
// views (/graph, /map, /funding). Uses a subtle guilloché watermark, a slim
// indeterminate mineral-teal progress bar, and honest stage copy so first-load
// waits never feel stuck.

import { Card, Eyebrow, Heading, Skeleton, Text } from "@hypercerts-org/ui-react";
import { type ReactNode, useEffect, useState } from "react";

export function NetworkLoadingStage({
  eyebrow,
  title,
  stages,
  statSlots = 5,
  controls,
  splitClassName,
}: {
  eyebrow: string;
  title: string;
  stages: readonly string[];
  statSlots?: number;
  controls?: ReactNode;
  splitClassName?: string;
}) {
  const [stageIdx, setStageIdx] = useState(0);
  const [longWait, setLongWait] = useState(false);

  useEffect(() => {
    const stepTimer = window.setInterval(() => {
      setStageIdx((prev) => (prev + 1 < stages.length ? prev + 1 : prev));
    }, 2400);
    const longTimer = window.setTimeout(() => setLongWait(true), 9000);
    return () => {
      window.clearInterval(stepTimer);
      window.clearTimeout(longTimer);
    };
  }, [stages.length]);

  const currentStage = stages[stageIdx] ?? stages[0] ?? "Loading network data…";

  return (
    <div className="network-explorer" aria-busy="true">
      {statSlots > 0 && (
        <div className="network-stats-strip" aria-hidden>
          {Array.from({ length: statSlots }, (_, i) => `slot-${i}`).map((key) => (
            <div key={key} className="network-stat">
              <Skeleton variant="line" className="skeleton-meta" />
              <Skeleton variant="line" className="skeleton-heading" />
            </div>
          ))}
        </div>
      )}

      {controls}

      <div className={splitClassName ? `network-split ${splitClassName}` : "network-split"}>
        <Card variant="panel" className="network-canvas-card">
          <div className="network-loading-stage" role="status" aria-live="polite">
            <div className="network-loading-art" aria-hidden="true">
              {/* biome-ignore lint/performance/noImgElement: static decorative guilloché SVG */}
              <img
                src="/assets/guilloche_01.svg"
                alt=""
                decoding="async"
                className="network-loading-guilloche"
              />
            </div>

            <div className="network-loading-inner">
              <Eyebrow as="p">{eyebrow}</Eyebrow>
              <Heading level={2} size="heading" className="network-loading-title">
                {title}
              </Heading>

              <div className="network-loading-bar-track" aria-hidden="true">
                <div className="network-loading-bar-sweep" />
              </div>

              <Text size="body-sm" tone="ink" className="network-loading-step">
                {currentStage}
              </Text>
              <Text size="body-sm" tone="muted" className="network-loading-note">
                {longWait
                  ? "Still assembling the live snapshot — this is normal on a cold cache and subsequent visits load immediately."
                  : "First load gathers live public records across the network (usually a few seconds) and is cached afterward."}
              </Text>
            </div>
          </div>
        </Card>

        <aside className="network-side-panel" aria-hidden>
          <Card variant="panel" className="network-inspector-card">
            <div className="network-leaderboard-head">
              <Skeleton variant="line" className="skeleton-meta" />
              <Skeleton variant="box" className="network-skeleton-switch" />
            </div>
            <div className="network-skeleton-rows">
              {Array.from({ length: 6 }, (_, i) => `row-${i}`).map((key) => (
                <div key={key} className="network-skeleton-row">
                  <Skeleton variant="circle" className="network-skeleton-avatar" />
                  <Skeleton variant="line" className="network-skeleton-name" />
                  <Skeleton variant="line" className="network-skeleton-count" />
                </div>
              ))}
            </div>
          </Card>
        </aside>
      </div>
    </div>
  );
}
