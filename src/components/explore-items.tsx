// Explore's results, matching the Workspace / Profile Projects Gallery cards
// and sortable panel List table. Plain view models only: the first page renders
// on the server, later ones in the browser.

import { Avatar, Card, Heading, IdentityLink, Skeleton, Text } from "@hypercerts-org/ui-react";
import { ArrowDown, ArrowUp, ArrowUpDown, Folder, User, Users } from "lucide-react";
import { ActorHandle, ActorName, avatarOf, identityOf } from "@/components/actor";
import { ActivityPost, skeletonSlots } from "@/components/cards";
import { IntentLink } from "@/components/intent-link";
import { hashSeed, ProjectCoverFallback } from "@/components/project-cover-fallback";
import { ActivityRow, RecordRowSkeleton } from "@/components/records";
import type { ExploreKind, ExploreView } from "@/lib/explore-state";
import { nameOf } from "@/lib/format";
import type { Age, ExploreAccount, ExploreActivity, ExploreProject } from "@/lib/hypercerts/views";
import { actorHref, projectHref } from "@/lib/routes";

export type ExploreItem = ExploreActivity | ExploreProject | ExploreAccount;
export type ExploreSortColumn = "name" | "owner" | "meta" | "date";
export type ExploreSortDirection = "asc" | "desc";
export type ExploreTableSort = {
  column: ExploreSortColumn;
  direction: ExploreSortDirection;
  onSort: (column: ExploreSortColumn) => void;
};

/** An item's key: a record's URI, an account's DID. */
export const exploreKey = (item: ExploreItem) => ("uri" in item ? item.uri : item.did);

function AgeText({ age }: { age: Age | null }) {
  if (!age) return <span className="work-table-empty">–</span>;
  return <time dateTime={age.iso}>{age.label}</time>;
}

function SortIcon({
  column,
  active,
  direction,
}: {
  column: ExploreSortColumn;
  active: ExploreSortColumn;
  direction: ExploreSortDirection;
}) {
  if (column !== active) {
    return <ArrowUpDown size={13} className="work-table-sort-icon" aria-hidden />;
  }
  const Icon = direction === "asc" ? ArrowUp : ArrowDown;
  return <Icon size={13} className="work-table-sort-icon" data-active="true" aria-hidden />;
}

function TableHeaderCell({
  column,
  label,
  sort,
  alignEnd = false,
  className,
}: {
  column: ExploreSortColumn;
  label: string;
  sort?: ExploreTableSort;
  alignEnd?: boolean;
  className?: string;
}) {
  if (!sort) {
    return (
      <th scope="col" className={className}>
        <span
          className={alignEnd ? "work-table-heading work-table-heading-end" : "work-table-heading"}
        >
          {label}
        </span>
      </th>
    );
  }
  const ariaSort =
    sort.column === column ? (sort.direction === "asc" ? "ascending" : "descending") : "none";
  return (
    <th scope="col" aria-sort={ariaSort} className={className}>
      <button
        type="button"
        className={alignEnd ? "work-table-sort work-table-sort-end" : "work-table-sort"}
        onClick={() => sort.onSort(column)}
      >
        {label}
        <SortIcon column={column} active={sort.column} direction={sort.direction} />
      </button>
    </th>
  );
}

function OwnerPill({
  author,
  className,
}: {
  author: ExploreProject["author"];
  className?: string;
}) {
  const Icon = author.isOrganization ? Users : User;
  return (
    <span
      className={className ? `work-owner-pill ${className}` : "work-owner-pill"}
      data-group={author.isOrganization || undefined}
    >
      <Icon size={12} strokeWidth={1.75} className="work-owner-pill-icon" aria-hidden />
      <span className="work-owner-pill-label" dir="auto">
        {nameOf(author)}
      </span>
    </span>
  );
}

function ExploreActivityRow({ activity }: { activity: ExploreActivity }) {
  return (
    <li className="list-item explore-row">
      <ActivityRow
        activity={activity}
        end={
          <>
            <IdentityLink
              {...identityOf(activity.author)}
              href={actorHref(activity.author)}
              className="list-item-who"
            />
            <AgeText age={activity.age} />
          </>
        }
      />
    </li>
  );
}

function ProjectsGallery({ projects }: { projects: ExploreProject[] }) {
  return (
    <div className="work-lanes">
      <ul className="work-gallery-grid">
        {projects.map((project) => {
          const when = project.age?.label ?? project.createdAt;
          const subtitle = project.location ?? project.summary;
          return (
            <li key={project.uri} className="work-gallery-card">
              <IntentLink href={projectHref(project)} className="work-gallery-link">
                <span className="work-gallery-cover">
                  {project.imageUrl ? (
                    // biome-ignore lint/performance/noImgElement: indexed images come from many hosts
                    <img src={project.imageUrl} alt="" loading="lazy" />
                  ) : (
                    <ProjectCoverFallback title={project.title} seed={project.uri} />
                  )}
                  <OwnerPill author={project.author} className="work-gallery-owner-overlay" />
                </span>
                <div className="work-gallery-body">
                  <div className="work-gallery-copy">
                    <Heading level={2} size="heading" className="work-gallery-title" dir="auto">
                      {project.title}
                    </Heading>
                    {subtitle && (
                      <Text size="body-sm" tone="muted" className="work-gallery-meta" dir="auto">
                        {subtitle}
                      </Text>
                    )}
                  </div>
                  {when && (
                    <div className="work-gallery-foot">
                      <Text as="span" size="body-sm" tone="muted" className="work-gallery-date">
                        {when}
                      </Text>
                    </div>
                  )}
                </div>
              </IntentLink>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function ProjectsTable({
  projects,
  sort,
}: {
  projects: ExploreProject[];
  sort?: ExploreTableSort;
}) {
  return (
    <Card variant="panel" className="work-table-card">
      <div className="work-table-scroll">
        <table className="work-table">
          <thead>
            <tr>
              <TableHeaderCell column="name" label="Project" sort={sort} />
              <TableHeaderCell column="owner" label="Owner" sort={sort} />
              <TableHeaderCell column="meta" label="Location" sort={sort} />
              <TableHeaderCell
                column="date"
                label="Published"
                sort={sort}
                alignEnd
                className="work-table-col-period"
              />
            </tr>
          </thead>
          <tbody>
            {projects.map((project) => (
              <tr key={project.uri} className="work-table-row">
                <td className="work-table-cell-project">
                  <IntentLink href={projectHref(project)} className="work-table-project-link">
                    <span className="work-table-thumb" aria-hidden>
                      {project.imageUrl ? (
                        // biome-ignore lint/performance/noImgElement: indexed images come from many hosts
                        <img src={project.imageUrl} alt="" loading="lazy" />
                      ) : (
                        <Folder size={16} strokeWidth={1.5} />
                      )}
                    </span>
                    <span className="work-table-title" dir="auto">
                      {project.title}
                    </span>
                  </IntentLink>
                </td>
                <td className="work-table-cell-owner">
                  <IntentLink href={actorHref(project.author)} className="work-table-owner-link">
                    <OwnerPill author={project.author} />
                  </IntentLink>
                </td>
                <td className="work-table-cell-location" dir="auto">
                  {project.location ?? <span className="work-table-empty">–</span>}
                </td>
                <td className="work-table-cell-period">
                  {project.age ? (
                    <AgeText age={project.age} />
                  ) : (
                    (project.createdAt ?? <span className="work-table-empty">–</span>)
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function AccountsGallery({ accounts }: { accounts: ExploreAccount[] }) {
  return (
    <div className="work-lanes">
      <ul className="work-gallery-grid explore-accounts-grid">
        {accounts.map((account) => {
          const tint = account.avatarUrl ? undefined : `avatar-tint-${hashSeed(account.did) % 5}`;
          return (
            <Card as="li" key={account.did} variant="panel" className="explore-account-card">
              <IntentLink href={actorHref(account)} className="explore-account-link">
                <Avatar {...avatarOf(account)} size="md" className={tint} />
                <span className="list-item-text">
                  <ActorName actor={account} className="list-item-title" />
                  <ActorHandle actor={account} className="list-item-meta" />
                </span>
              </IntentLink>
              {account.description && (
                <Text size="body-sm" tone="muted" className="explore-account-bio clamp" dir="auto">
                  {account.description}
                </Text>
              )}
            </Card>
          );
        })}
      </ul>
    </div>
  );
}

function AccountsTable({
  accounts,
  sort,
}: {
  accounts: ExploreAccount[];
  sort?: ExploreTableSort;
}) {
  return (
    <Card variant="panel" className="work-table-card">
      <div className="work-table-scroll">
        <table className="work-table">
          <thead>
            <tr>
              <TableHeaderCell column="name" label="Account" sort={sort} />
              <TableHeaderCell column="meta" label="Handle" sort={sort} />
              <TableHeaderCell
                column="date"
                label="Active"
                sort={sort}
                alignEnd
                className="work-table-col-period"
              />
            </tr>
          </thead>
          <tbody>
            {accounts.map((account) => (
              <tr key={account.did} className="work-table-row">
                <td className="work-table-cell-project">
                  <IntentLink href={actorHref(account)} className="work-table-project-link">
                    <Avatar {...avatarOf(account)} size="sm" />
                    <span className="explore-account-table-text">
                      <ActorName actor={account} className="work-table-title" />
                      {account.description && (
                        <span className="explore-account-table-bio" dir="auto">
                          {account.description}
                        </span>
                      )}
                    </span>
                  </IntentLink>
                </td>
                <td className="work-table-cell-location">
                  {account.handle ? (
                    <ActorHandle actor={account} />
                  ) : (
                    <span className="work-table-empty">–</span>
                  )}
                </td>
                <td className="work-table-cell-period">
                  <AgeText age={account.age} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

export function ExploreItems({
  kind,
  items,
  view = "list",
  sort,
}: {
  kind: ExploreKind;
  items: ExploreItem[];
  view?: ExploreView;
  sort?: ExploreTableSort;
}) {
  if (kind === "activities") {
    if (view === "gallery") {
      return (
        <ul className="posts divided">
          {(items as ExploreActivity[]).map((activity) => (
            <ActivityPost key={activity.uri} activity={activity} />
          ))}
        </ul>
      );
    }
    return (
      <ul className="list-items explore-rows divided">
        {(items as ExploreActivity[]).map((activity) => (
          <ExploreActivityRow key={activity.uri} activity={activity} />
        ))}
      </ul>
    );
  }

  if (kind === "projects") {
    return view === "gallery" ? (
      <ProjectsGallery projects={items as ExploreProject[]} />
    ) : (
      <ProjectsTable projects={items as ExploreProject[]} sort={sort} />
    );
  }

  return view === "gallery" ? (
    <AccountsGallery accounts={items as ExploreAccount[]} />
  ) : (
    <AccountsTable accounts={items as ExploreAccount[]} sort={sort} />
  );
}

/** Gallery cards on their way for Explore Projects / Accounts (default Gallery view). */
export function ExploreGallerySkeleton({ count = 6, kind }: { count?: number; kind: ExploreKind }) {
  if (kind === "accounts") {
    return (
      <div className="work-lanes" aria-hidden>
        <div className="work-gallery-grid">
          {skeletonSlots(count).map((slot) => (
            <div key={slot} className="explore-account-card">
              <div className="explore-account-card-head">
                <Skeleton variant="box" className="skeleton-person-avatar" />
                <Skeleton variant="text" lines={2} className="record-row-text" />
              </div>
              <Skeleton variant="text" lines={2} />
            </div>
          ))}
        </div>
      </div>
    );
  }
  return (
    <div className="work-lanes" aria-hidden>
      <div className="work-gallery-grid">
        {skeletonSlots(count).map((slot) => (
          <div key={slot} className="work-gallery-card">
            <span className="work-gallery-cover">
              <Skeleton variant="box" className="work-gallery-cover-skeleton" />
            </span>
            <div className="work-gallery-body">
              <div className="work-gallery-copy">
                <Skeleton variant="text" lines={2} />
              </div>
              <div className="work-gallery-foot">
                <Skeleton variant="line" className="skeleton-meta" />
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Rows on their way: a picture (or avatar), a title and a line, then the author. */
export function ExploreRowsSkeleton({ rows = 8, kind }: { rows?: number; kind: ExploreKind }) {
  return (
    <div className="list-items explore-rows divided" aria-hidden>
      {skeletonSlots(rows).map((slot) => (
        <div key={slot} className="list-item explore-row">
          {kind === "accounts" ? (
            <>
              <div className="skeleton-identity list-item-main">
                <Skeleton variant="box" className="skeleton-person-avatar" />
                <Skeleton variant="text" lines={2} className="record-row-text" />
              </div>
              <Skeleton variant="line" className="explore-row-who-skeleton" />
            </>
          ) : (
            <RecordRowSkeleton
              end={<Skeleton variant="line" className="explore-row-who-skeleton" />}
            />
          )}
        </div>
      ))}
    </div>
  );
}
