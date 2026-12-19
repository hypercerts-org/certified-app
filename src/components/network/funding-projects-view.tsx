"use client";

// Projects view for /funding:
// - Desktop (>= 48rem): squarified treemap mosaic (top 24 projects + ProjectCoverFallback)
//   + Maximize fullscreen button + Selected project inspector rail + full ranked list
// - Mobile (< 48rem): clean 2-column visual card grid + ResponsiveDialog detail sheet on tap

import { Button, Card, Eyebrow, Heading, ResponsiveDialog, Text } from "@hypercerts-org/ui-react";
import { type RefObject, useMemo, useState } from "react";
import { ExternalImage } from "@/components/cards";
import { Empty } from "@/components/empty";
import { ArrowRight, Funding, Maximize } from "@/components/icons";
import { ProjectCoverFallback } from "@/components/project-cover-fallback";
import { formatCount, formatCurrency } from "@/lib/format";
import { buildTreemapProjects, squarifyTreemap } from "@/lib/network/funding-layout";
import type { ProjectFundingAggregate } from "@/lib/network/funding-types";

const COMPACT_TILE_WIDTH = 15;
const COMPACT_TILE_HEIGHT = 15;
const MOBILE_CARD_INITIAL = 12;

function ProjectSparkline({ values }: { values: readonly number[] }) {
  if (values.length < 2) return null;
  const width = 220;
  const height = 40;
  const max = Math.max(0, ...values) || 1;
  const stepX = width / (values.length - 1);
  const points = values.map((v, i) => {
    const x = i * stepX;
    const y = height - 4 - (v / max) * (height - 10);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const area = `0,${height} ${points.join(" ")} ${width},${height}`;

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="network-sparkline" aria-hidden="true">
      <polygon points={area} className="network-sparkline-area" />
      <polyline points={points.join(" ")} className="network-sparkline-line" />
    </svg>
  );
}

function ProjectDetailBody({
  project,
  currency,
  onViewReceipts,
}: {
  project: ProjectFundingAggregate;
  currency: string;
  onViewReceipts: (uri: string) => void;
}) {
  const anonShare =
    project.gifts > 0 ? Math.round((project.anonymousGifts / project.gifts) * 100) : 0;

  return (
    <div className="network-project-detail-body">
      <dl className="network-inspector-metrics">
        <div>
          <dt>Received</dt>
          <dd>{formatCurrency(project.total, currency, { wholeAboveThousand: true })}</dd>
        </div>
        <div>
          <dt>Contributions</dt>
          <dd>{formatCount(project.gifts)}</dd>
        </div>
        <div>
          <dt>Named</dt>
          <dd>{formatCount(project.namedDonors)}</dd>
        </div>
      </dl>

      {project.gifts > 0 && (
        <Text size="body-sm" tone="muted">
          {anonShare}% anonymous · {formatCount(project.gifts, "receipt", "receipts")}
        </Text>
      )}

      {project.sparkline.length >= 2 && (
        <div className="network-sparkline-box">
          <Text as="span" size="micro" tone="muted">
            Daily activity
          </Text>
          <ProjectSparkline values={project.sparkline} />
        </div>
      )}

      <div className="network-inspector-actions">
        {project.href !== "#" && (
          <Button href={project.href} size="sm" variant="primary">
            Open project
            <ArrowRight size={14} aria-hidden />
          </Button>
        )}
        <Button size="sm" variant="secondary" onClick={() => onViewReceipts(project.uri)}>
          View receipts
        </Button>
      </div>
    </div>
  );
}

export function FundingProjectsView({
  projects,
  totalReceipts,
  currency,
  selectedUri,
  fullscreen,
  canFullscreen,
  fullscreenButtonRef,
  onSelect,
  onViewReceipts,
  onToggleFullscreen,
}: {
  projects: readonly ProjectFundingAggregate[];
  totalReceipts: number;
  currency: string;
  selectedUri: string | null;
  fullscreen: boolean;
  canFullscreen: boolean;
  fullscreenButtonRef: RefObject<HTMLButtonElement | null>;
  onSelect: (uri: string) => void;
  onViewReceipts: (uri: string) => void;
  onToggleFullscreen: () => void;
}) {
  const [mobileSheetProject, setMobileSheetProject] = useState<ProjectFundingAggregate | null>(
    null,
  );
  const [showAllMobile, setShowAllMobile] = useState(false);

  const treemapProjects = useMemo(() => buildTreemapProjects(projects), [projects]);
  const rects = useMemo(
    () =>
      squarifyTreemap(
        treemapProjects.map((item) => ({ item, value: item.total })),
        100,
        100,
      ),
    [treemapProjects],
  );

  const activeProject = useMemo(() => {
    if (projects.length === 0) return null;
    if (selectedUri) {
      const hit = projects.find((p) => p.uri === selectedUri);
      if (hit) return hit;
    }
    return projects[0] ?? null;
  }, [projects, selectedUri]);

  if (totalReceipts === 0) {
    return (
      <Empty
        icon={Funding}
        title="No funding receipts match these filters"
        description="Try expanding the time range, switching currency, or enabling more confirmation sources."
      />
    );
  }

  if (projects.length === 0) {
    return (
      <Empty
        icon={Funding}
        title="No project-linked receipts in this view"
        description="These receipts were recorded directly to accounts without a linked project. Check the Accounts or Receipts tabs."
      />
    );
  }

  const visibleMobileProjects = showAllMobile ? projects : projects.slice(0, MOBILE_CARD_INITIAL);

  return (
    <>
      {/* Desktop: Proportional treemap mosaic + inspector rail */}
      <div className="network-split network-funding-projects-desktop">
        <Card variant="panel" className="network-canvas-card network-treemap-card">
          {!fullscreen && canFullscreen && (
            <div className="network-stage-float-controls">
              <div className="projects-map-control-group">
                <button
                  ref={fullscreenButtonRef}
                  type="button"
                  className="projects-map-control-btn"
                  aria-label="Fullscreen mosaic"
                  title="Fullscreen"
                  onClick={onToggleFullscreen}
                >
                  <Maximize size={16} aria-hidden />
                </button>
              </div>
            </div>
          )}

          <ul className="network-treemap" aria-label="Funded projects proportional mosaic">
            {rects.map((rect) => {
              const { item } = rect;
              const selected = activeProject?.uri === item.uri;
              const compact = rect.w < COMPACT_TILE_WIDTH || rect.h < COMPACT_TILE_HEIGHT;
              const formattedTotal = formatCurrency(item.total, currency, {
                wholeAboveThousand: true,
              });
              const ariaLabel = `${item.title}, ${formattedTotal}, ${formatCount(item.gifts, "contribution", "contributions")}`;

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
                    aria-label={ariaLabel}
                    aria-pressed={selected}
                    onClick={() => onSelect(item.uri)}
                  >
                    {item.imageUrl ? (
                      <ExternalImage src={item.imageUrl} className="network-treemap-bg" />
                    ) : (
                      <span className="network-treemap-fallback" aria-hidden>
                        <ProjectCoverFallback title={item.title} seed={item.uri} />
                      </span>
                    )}
                    <span className="network-treemap-scrim" aria-hidden />
                    {!compact && (
                      <span className="network-treemap-label">
                        <span className="network-treemap-title">{item.title}</span>
                        <span className="network-treemap-amount">{formattedTotal}</span>
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </Card>

        <aside className="network-side-panel" aria-label="Selected project funding">
          {activeProject && (
            <Card variant="panel" className="network-inspector-card">
              <Eyebrow as="p">Selected project</Eyebrow>
              <Heading level={2} size="heading">
                {activeProject.title}
              </Heading>
              <ProjectDetailBody
                project={activeProject}
                currency={currency}
                onViewReceipts={onViewReceipts}
              />
            </Card>
          )}

          <Card variant="panel" className="network-inspector-card network-funding-list-card">
            <Eyebrow as="p">All funded projects ({formatCount(projects.length)})</Eyebrow>
            <div className="network-inspector-scroll">
              <ol className="network-leaderboard-list">
                {projects.map((p) => (
                  <li key={p.uri}>
                    <button
                      type="button"
                      className="network-leaderboard-row"
                      data-selected={activeProject?.uri === p.uri || undefined}
                      onClick={() => onSelect(p.uri)}
                    >
                      <span className="network-leaderboard-name">{p.title}</span>
                      <span className="network-leaderboard-count">
                        {formatCurrency(p.total, currency, { wholeAboveThousand: true })}
                      </span>
                    </button>
                  </li>
                ))}
              </ol>
            </div>
          </Card>
        </aside>
      </div>

      {/* Mobile: 2-column visual card grid + sheet inspector */}
      <div className="network-funding-projects-mobile">
        <ul className="network-project-grid" aria-label="Funded projects">
          {visibleMobileProjects.map((project) => {
            const amount = formatCurrency(project.total, currency, { wholeAboveThousand: true });
            return (
              <li key={project.uri}>
                <button
                  type="button"
                  className="network-project-card"
                  onClick={() => {
                    onSelect(project.uri);
                    setMobileSheetProject(project);
                  }}
                >
                  <span className="network-project-card-media" aria-hidden>
                    {project.imageUrl ? (
                      <ExternalImage src={project.imageUrl} className="network-treemap-bg" />
                    ) : (
                      <ProjectCoverFallback title={project.title} seed={project.uri} />
                    )}
                  </span>
                  <span className="network-project-card-copy">
                    <span className="network-project-card-title">{project.title}</span>
                    <span className="network-project-card-amount">{amount}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>

        {projects.length > MOBILE_CARD_INITIAL && (
          <div className="network-funding-more-wrap">
            <Button size="sm" variant="secondary" onClick={() => setShowAllMobile((prev) => !prev)}>
              {showAllMobile
                ? "Show fewer projects"
                : `Show all ${formatCount(projects.length)} projects`}
            </Button>
          </div>
        )}

        <ResponsiveDialog
          open={mobileSheetProject !== null}
          onClose={() => setMobileSheetProject(null)}
          title={mobileSheetProject?.title ?? "Project funding"}
        >
          {mobileSheetProject && (
            <ProjectDetailBody
              project={mobileSheetProject}
              currency={currency}
              onViewReceipts={(uri) => {
                setMobileSheetProject(null);
                onViewReceipts(uri);
              }}
            />
          )}
        </ResponsiveDialog>
      </div>
    </>
  );
}
