"use client";

// Client wrapper for an individual's Workspace Overview main column: lets the
// user switch between All (personal + groups), My groups, and Only mine,
// updating both the "At a glance" Certified dossier band and "Recent activity".

import { Banner, Button, Eyebrow, Heading, Text } from "@hypercerts-org/ui-react";
import { useQuery } from "@tanstack/react-query";
import { useId } from "react";
import { IntentLink } from "@/components/intent-link";
import { WorkspaceTrail, WorkspaceTrailSkeleton } from "@/components/workspace-trail";
import { formatCount } from "@/lib/format";
import type { Count, WorkspaceTrailItem, WorkspaceTrailScope } from "@/lib/hypercerts/queries";
import type { Page } from "@/lib/hypercerts/views";
import { workspaceTrailQuery } from "@/lib/query-keys";
import { useWorkspaceScope } from "@/lib/workspace-scope";

export type OverviewFigure = {
  label: string;
  value: Count | number;
  href: string;
};

const SCOPE_OPTIONS: readonly { value: WorkspaceTrailScope; label: string }[] = [
  { value: "all", label: "All" },
  { value: "groups", label: "My organizations" },
  { value: "personal", label: "Personal" },
];

const SCOPE_STAMPS: Record<WorkspaceTrailScope, string> = {
  all: "You and your organizations",
  groups: "Your organizations",
  personal: "Personal account",
};

const TRAIL_DESCRIPTIONS: Record<WorkspaceTrailScope, string> = {
  all: "Actions by you and your organizations across the network.",
  groups: "Actions by your organizations across the network.",
  personal: "Actions by you across the network.",
};

const formatFigureValue = (value: Count | number) =>
  typeof value === "number"
    ? formatCount(value)
    : `${formatCount(value.value)}${value.capped ? "+" : ""}`;

/** Certified dossier band: whisper-subtle guilloché rosette behind oversized display numerals. */
export function OverviewDossier({
  figures,
  stamp,
}: {
  figures: readonly OverviewFigure[];
  stamp?: string;
}) {
  return (
    <div className="overview-dossier">
      <div className="overview-dossier-art" aria-hidden="true">
        {/* biome-ignore lint/performance/noImgElement: static decorative SVG */}
        <img
          src="/assets/guilloche_01.svg"
          alt=""
          decoding="async"
          fetchPriority="low"
          className="guilloche-plate-img"
        />
      </div>
      {stamp && (
        <Eyebrow as="p" className="overview-dossier-stamp">
          {stamp}
        </Eyebrow>
      )}
      <ul className="overview-dossier-figures" aria-label="Account summary">
        {figures.map((figure) => {
          const numeric = typeof figure.value === "number" ? figure.value : figure.value.value;
          return (
            <li
              key={figure.label}
              className="overview-dossier-item"
              data-zero={numeric === 0 || undefined}
            >
              <IntentLink href={figure.href} className="overview-dossier-link">
                <span className="overview-dossier-value">{formatFigureValue(figure.value)}</span>
                <span className="overview-dossier-label">{figure.label}</span>
              </IntentLink>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function WorkspaceOverviewStats({
  did,
  hasGroups,
  figuresByScope,
}: {
  did: string;
  hasGroups: boolean;
  figuresByScope: Record<WorkspaceTrailScope, OverviewFigure[]>;
}) {
  const [scope, setScope] = useWorkspaceScope(did);
  const statsHeadingId = useId();
  const activeScope: WorkspaceTrailScope = hasGroups ? scope : "personal";

  return (
    <div className="overview-top-group">
      {hasGroups && (
        <div className="overview-scope-bar">
          {/* biome-ignore lint/a11y/useSemanticElements: fieldset breaks inline-flex hit-testing in WebKit */}
          <div className="work-filter-switch" role="group" aria-label="Filter overview by account">
            {SCOPE_OPTIONS.map((option) => (
              <button
                key={option.value}
                type="button"
                aria-pressed={scope === option.value}
                className="work-filter-option"
                onClick={() => setScope(option.value)}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>
      )}

      <section className="overview-section" aria-labelledby={statsHeadingId}>
        <div className="overview-section-head">
          <Heading id={statsHeadingId} level={2} size="heading">
            At a glance
          </Heading>
        </div>
        <OverviewDossier
          figures={figuresByScope[activeScope]}
          stamp={hasGroups ? SCOPE_STAMPS[activeScope] : undefined}
        />
      </section>
    </div>
  );
}

export function WorkspaceOverviewTrail({
  did,
  hasGroups,
  initialScope,
  initialTrail,
}: {
  did: string;
  hasGroups: boolean;
  initialScope: WorkspaceTrailScope;
  initialTrail: Page<WorkspaceTrailItem>;
}) {
  const [scope] = useWorkspaceScope(did);
  const trailHeadingId = useId();

  const activeScope: WorkspaceTrailScope = hasGroups ? scope : "personal";
  const needsFetch = activeScope !== initialScope;
  const scopedTrail = useQuery({
    ...workspaceTrailQuery(did, activeScope),
    enabled: needsFetch,
  });
  const activeTrail = needsFetch ? scopedTrail.data : initialTrail;

  return (
    <section className="overview-section" aria-labelledby={trailHeadingId}>
      <div className="overview-section-head">
        <div>
          <Heading id={trailHeadingId} level={2} size="heading">
            Recent activity
          </Heading>
          <Text size="body-sm" tone="muted">
            {TRAIL_DESCRIPTIONS[activeScope]}
          </Text>
        </div>
      </div>
      {needsFetch && scopedTrail.isPending ? (
        <WorkspaceTrailSkeleton />
      ) : needsFetch && scopedTrail.isError ? (
        <Banner tone="danger">
          Couldn&apos;t load this activity view right now.{" "}
          <Button variant="ghost" size="sm" onClick={() => void scopedTrail.refetch()}>
            Try again
          </Button>
        </Banner>
      ) : activeTrail ? (
        <WorkspaceTrail
          key={activeScope}
          did={did}
          initial={activeTrail}
          includeGroups={activeScope !== "personal"}
          scope={activeScope}
        />
      ) : null}
    </section>
  );
}
