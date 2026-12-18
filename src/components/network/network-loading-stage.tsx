// The graph's loading plate, in the place and shape of the explorer it stands
// in for: its controls, the canvas with a guilloché watermark and a moving
// bar, and the side panel's rows. It says only what is true (the network is
// loading, and a first load takes a while); the page's own header names it.

import { Card, Skeleton, Text } from "@hypercerts-org/ui-react";
import type { ReactNode } from "react";

export function NetworkExplorerSkeleton({ chipKeys }: { chipKeys: readonly string[] }) {
  return (
    <NetworkLoadingStage
      splitClassName="network-graph-split"
      controls={
        <div className="network-controls-stack" aria-hidden>
          <div className="network-toolbar">
            <Skeleton variant="box" className="network-skeleton-search" />
            <Skeleton variant="box" className="network-skeleton-scope" />
          </div>
          <div className="feed-kind-bar network-kind-bar">
            {chipKeys.map((key) => (
              <Skeleton key={key} variant="box" className="network-skeleton-chip" />
            ))}
          </div>
        </div>
      }
    />
  );
}

function NetworkLoadingStage({
  controls,
  splitClassName,
}: {
  controls?: ReactNode;
  splitClassName?: string;
}) {
  return (
    <div className="network-explorer" aria-busy="true">
      {controls}

      <div className={splitClassName ? `network-split ${splitClassName}` : "network-split"}>
        <Card variant="panel" className="network-canvas-card">
          <div className="network-loading-stage" role="status">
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
              <div className="network-loading-bar-track" aria-hidden="true">
                <div className="network-loading-bar-sweep" />
              </div>
              <Text size="body-sm" tone="ink" className="network-loading-step">
                Loading the network…
              </Text>
              <Text size="body-sm" tone="muted" className="network-loading-note">
                The first load reads public records from across the network and can take a few
                seconds. Later visits are quicker.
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
