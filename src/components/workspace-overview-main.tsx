"use client";

// Client wrapper for an individual's Workspace Overview main column: lets the
// user switch between All (personal + groups), My groups, and Only mine,
// updating both the "At a glance" Certified dossier band and "Recent activity".

import {
  Banner,
  Button,
  Eyebrow,
  Heading,
  SegmentedControl,
  Skeleton,
  Text,
} from "@hypercerts-org/ui-react";
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, Suspense, use, useId } from "react";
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

/** The figures' labels, in order: what the skeleton shows before the counts. */
const FIGURE_LABELS = ["Projects", "Endorsements", "Badges", "Followers", "Following"];

/**
 * Certified dossier band: whisper-subtle guilloché rosette behind oversized
 * display numerals. Its figures are its children (`DossierFigures`, or
 * `DossierFiguresSkeleton` while the counts load), so the band, its stamp and
 * its cells are drawn at once and only the numbers wait.
 */
export function OverviewDossier({ stamp, children }: { stamp?: string; children: ReactNode }) {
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
      {children}
    </div>
  );
}

export function DossierFigures({ figures }: { figures: readonly OverviewFigure[] }) {
  return (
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
  );
}

/** The same cells and labels, with a block where each number will be. */
export function DossierFiguresSkeleton() {
  return (
    <ul className="overview-dossier-figures" aria-hidden="true">
      {FIGURE_LABELS.map((label) => (
        <li key={label} className="overview-dossier-item">
          <span className="overview-dossier-link" data-loading>
            <Skeleton variant="box" className="overview-dossier-value-skeleton" />
            <span className="overview-dossier-label">{label}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

/** The figures of the scope chosen, once its counts have arrived. */
function ScopedFigures({
  figuresByScope,
  scope,
}: {
  figuresByScope: Promise<Record<WorkspaceTrailScope, OverviewFigure[]>>;
  scope: WorkspaceTrailScope;
}) {
  return <DossierFigures figures={use(figuresByScope)[scope]} />;
}

export function WorkspaceOverviewStats({
  hasGroups,
  figuresByScope,
}: {
  hasGroups: boolean;
  /** Streams in after the band is drawn: only the numbers wait for it. */
  figuresByScope: Promise<Record<WorkspaceTrailScope, OverviewFigure[]>>;
}) {
  const [scope, setScope] = useWorkspaceScope();
  const statsHeadingId = useId();
  const activeScope: WorkspaceTrailScope = hasGroups ? scope : "personal";

  return (
    <div className="overview-top-group">
      {hasGroups && (
        <div className="overview-scope-bar">
          <SegmentedControl
            label="Filter overview by account"
            value={scope}
            onChange={(next) => setScope(next as WorkspaceTrailScope)}
            options={[...SCOPE_OPTIONS]}
          />
        </div>
      )}

      <section className="overview-section" aria-labelledby={statsHeadingId}>
        <div className="overview-section-head">
          <Heading id={statsHeadingId} level={2} size="heading">
            At a glance
          </Heading>
        </div>
        <OverviewDossier stamp={hasGroups ? SCOPE_STAMPS[activeScope] : undefined}>
          <Suspense fallback={<DossierFiguresSkeleton />}>
            <ScopedFigures figuresByScope={figuresByScope} scope={activeScope} />
          </Suspense>
        </OverviewDossier>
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
  const [scope] = useWorkspaceScope();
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
