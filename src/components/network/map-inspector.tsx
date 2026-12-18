"use client";

import { Avatar, Badge, Button, Eyebrow, Heading, Text } from "@hypercerts-org/ui-react";
import { ArrowUpRight, Focus, Graph, Location, Scan, X } from "@/components/icons";
import { IntentLink } from "@/components/intent-link";
import type { NetworkMapArea, NetworkMapPin } from "@/lib/hypercerts/queries";
import { MAP_COHORT_META } from "@/lib/network/map-cohorts";
import { formatArea } from "@/lib/network/map-geometry";

/**
 * Shared pin & drawn-area detail inspector. Desktop renders it inside the side
 * panel `<Card>` (`inSheet={false}`); mobile fullscreen renders it inside the
 * Details bottom sheet (`inSheet={true}`) with `level={3}` headings.
 */
export function MapSelectionInspector({
  selectedPin,
  selectedArea,
  inSheet = false,
  onClose,
  onZoomPin,
  onFitArea,
}: {
  selectedPin: NetworkMapPin | null;
  selectedArea: NetworkMapArea | null;
  inSheet?: boolean;
  onClose: () => void;
  onZoomPin: (pin: NetworkMapPin) => void;
  onFitArea: (area: NetworkMapArea) => void;
}) {
  const headingLevel = inSheet ? 3 : 2;

  if (selectedPin) {
    const content = (
      <>
        <div className="network-inspector-head">
          <div className="network-inspector-identity">
            <Avatar
              src={selectedPin.imageUrl ?? undefined}
              name={selectedPin.title}
              shape="square"
              size="md"
            />
            <div className="network-inspector-title-wrap">
              {!inSheet && (
                <Eyebrow as="p">
                  {selectedPin.kind === "project" ? "Project" : "Organization"}
                </Eyebrow>
              )}
              <Heading level={headingLevel} size="heading" className="network-inspector-name">
                {selectedPin.title}
              </Heading>
              {selectedPin.placeName && (
                <Text size="body-sm" tone="muted" className="network-map-place-line">
                  <Location size={13} aria-hidden />
                  <span>{selectedPin.placeName}</span>
                </Text>
              )}
              {selectedPin.cohorts.length > 0 && (
                <div className="network-inspector-badges">
                  {selectedPin.cohorts.map((id) => (
                    <Badge key={id} variant="neutral">
                      <span
                        className={`network-swatch ${MAP_COHORT_META[id].toneClass}`}
                        aria-hidden
                      />
                      {MAP_COHORT_META[id].label}
                    </Badge>
                  ))}
                </div>
              )}
            </div>
          </div>
          {!inSheet && (
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              tooltip=""
              className="network-icon-close"
              aria-label="Close selection"
              onClick={onClose}
            >
              <X size={15} aria-hidden />
            </Button>
          )}
        </div>

        {selectedPin.subtitle && (
          <Text size="body-sm" tone="muted" className="network-inspector-summary">
            {selectedPin.subtitle}
          </Text>
        )}

        <div className="network-inspector-actions">
          <Button variant="primary" size="sm" href={selectedPin.href}>
            Open {selectedPin.kind === "project" ? "project" : "profile"}
            <ArrowUpRight size={14} aria-hidden />
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => onZoomPin(selectedPin)}
          >
            <Focus size={14} aria-hidden />
            Center
          </Button>
          {selectedPin.kind === "organization" && (
            <Button
              variant="secondary"
              size="sm"
              href={`/graph?focus=${encodeURIComponent(selectedPin.refId)}`}
            >
              <Graph size={14} aria-hidden />
              Graph
            </Button>
          )}
        </div>
      </>
    );

    return inSheet ? <div className="network-sheet-inspector">{content}</div> : content;
  }

  if (!selectedArea) return null;

  const usagesBody =
    selectedArea.usages.length > 0 ? (
      <ul className="network-neighbor-list">
        {selectedArea.usages.map((usage) => (
          <li key={usage.href}>
            <IntentLink href={usage.href} className="network-neighbor-row">
              <Avatar
                src={usage.imageUrl ?? undefined}
                name={usage.title}
                shape="square"
                size="sm"
              />
              <span className="network-neighbor-copy">
                <span className="network-neighbor-name">{usage.title}</span>
                <span className="network-neighbor-meta">
                  {usage.kind === "project" ? "Project" : "Organization"}
                </span>
              </span>
              <ArrowUpRight size={14} aria-hidden />
            </IntentLink>
          </li>
        ))}
      </ul>
    ) : (
      <Text size="body-sm" tone="muted">
        Published location boundary with no linked project yet.
      </Text>
    );

  const areaContent = (
    <>
      <div className="network-inspector-head">
        <div className="network-inspector-title-wrap">
          <Eyebrow as="p">Drawn area · {formatArea(selectedArea.areaKm2)}</Eyebrow>
          <Heading level={headingLevel} size="heading" className="network-inspector-name">
            {selectedArea.name}
          </Heading>
          {selectedArea.region && (
            <Text size="body-sm" tone="muted">
              {selectedArea.region}
            </Text>
          )}
        </div>
        {!inSheet && (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            tooltip=""
            className="network-icon-close"
            aria-label="Close site details"
            onClick={onClose}
          >
            <X size={15} aria-hidden />
          </Button>
        )}
      </div>

      <div className="network-inspector-actions">
        <Button type="button" variant="secondary" size="sm" onClick={() => onFitArea(selectedArea)}>
          <Scan size={14} aria-hidden />
          Fit boundary
        </Button>
      </div>

      {inSheet ? (
        <div className="network-sheet-inspector-list">{usagesBody}</div>
      ) : (
        <div className="network-inspector-scroll">{usagesBody}</div>
      )}
    </>
  );

  return inSheet ? <div className="network-sheet-inspector">{areaContent}</div> : areaContent;
}
