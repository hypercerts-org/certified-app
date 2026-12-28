// Workspace → Projects: builds the project portfolio (Created and Funded)
// with derived activity timeframes for Gallery, List, and Map views.

import { Skeleton } from "@hypercerts-org/ui-react";
import { skeletonSlots } from "@/components/records/cards";
import { WorkLanesToolbarSkeleton } from "@/components/workspace/work-lanes-toolbar";
import {
  type ProjectLane,
  ScopedWorkProjectsView,
  WorkProjectsView,
} from "@/components/workspace/work-projects-view";
import type { WorkspaceProjectEntry } from "@/server/hypercerts/queries";
import { projectTimeframe } from "@/server/hypercerts/views";

/** Builds the project items for `WorkProjectsView` (Gallery, List, or Map). */
export function WorkLanes({
  did,
  entries,
  hasGroups,
  truncated,
  mode = "workspace",
  isGroup = false,
}: {
  did: string;
  entries: readonly WorkspaceProjectEntry[];
  hasGroups: boolean;
  truncated: boolean;
  mode?: "workspace" | "profile";
  isGroup?: boolean;
}) {
  const lanes: ProjectLane[] = entries.map(({ project, owner, activities, involvement }) => {
    const timeframe = projectTimeframe(activities);
    const createdMs = project.createdAtIso ? Date.parse(project.createdAtIso) : Number.NaN;
    const fallbackMs = Number.isNaN(createdMs) ? null : createdMs;
    return {
      project,
      owner,
      involvement,
      period: timeframe.label,
      periodStartMs: timeframe.startMs ?? fallbackMs,
      periodEndMs: timeframe.endMs ?? fallbackMs,
    };
  });

  const props = {
    did,
    lanes,
    hasGroups,
    truncatedNote: truncated ? "Showing the first 500 projects." : null,
    mode,
    isGroup,
  };
  // Only a workspace with organizations filters by account (?scope=).
  return mode === "workspace" && hasGroups ? (
    <ScopedWorkProjectsView {...props} />
  ) : (
    <WorkProjectsView {...props} />
  );
}

/** The toolbar as it will be (inert), then gallery card skeletons. */
export function WorkLanesSkeleton() {
  return (
    <div className="work-lanes" aria-hidden>
      <WorkLanesToolbarSkeleton />
      <div className="work-gallery-grid">
        {skeletonSlots(6).map((slot) => (
          <div key={slot} className="work-gallery-card">
            <div className="work-gallery-cover">
              <Skeleton variant="box" className="work-gallery-cover-skeleton" />
            </div>
            <div className="work-gallery-body">
              <Skeleton variant="text" lines={2} />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
