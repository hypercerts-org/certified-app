"use client";

// Calm, on-brand loading plate shown inside <Suspense> fallbacks for network-wide
// views (/graph, /map, /funding). Uses a subtle guilloché watermark, a slim
// indeterminate mineral-teal progress bar, and honest stage copy so first-load
// waits never feel stuck.

import { Card, Eyebrow, Skeleton, Text } from "@hypercerts-org/ui-react";
import { useEffect, useState } from "react";

export function NetworkLoadingStage({
  eyebrow,
  title,
  stages,
  statSlots = 5,
}: {
  eyebrow: string;
  title: string;
  stages: readonly string[];
  statSlots?: number;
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

      <div className="network-split">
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
              <p className="network-loading-title">{title}</p>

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

        <Card variant="panel" className="network-inspector-card" aria-hidden>
          <Skeleton variant="text" lines={8} />
        </Card>
      </div>
    </div>
  );
}
