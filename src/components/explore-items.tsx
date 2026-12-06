// Explore's results, matching the Workspace / Profile Projects Gallery cards
// and sortable panel List table. Plain view models only: the first page renders
// on the server, later ones in the browser.

import { Avatar, Card, Heading, IdentityLink, Skeleton, Text } from "@hypercerts-org/ui-react";
import { Folder } from "lucide-react";
import { ActorHandle, ActorName, avatarOf, identityOf } from "@/components/actor";
import { ActivityPost, skeletonSlots } from "@/components/cards";
import { IntentLink } from "@/components/intent-link";
import { OwnerPill } from "@/components/owner-pill";
import { hashSeed, ProjectCoverFallback } from "@/components/project-cover-fallback";
import { ActivityRow, RecordRowSkeleton } from "@/components/records";
import type { ExploreKind, ExploreView } from "@/lib/explore-state";
import { nameOf } from "@/lib/format";
import type { Age, ExploreAccount, ExploreActivity, ExploreProject } from "@/lib/hypercerts/views";
import { actorHref, projectHref } from "@/lib/routes";

export type ExploreItem = ExploreActivity | ExploreProject | ExploreAccount;

/** An item's key: a record's URI, an account's DID. */
export const exploreKey = (item: ExploreItem) => ("uri" in item ? item.uri : item.did);

function AgeText({ age }: { age: Age | null }) {
  if (!age) return <span className="work-table-empty">–</span>;
  return <time dateTime={age.iso}>{age.label}</time>;
}

function TableHeaderCell({
  label,
  alignEnd = false,
  className,
}: {
  label: string;
  alignEnd?: boolean;
  className?: string;
}) {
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

export function ExploreFeaturedRow({ projects }: { projects: ExploreProject[] }) {
  return (
    <ul className="explore-featured-grid">
      {projects.map((project) => {
        const meta = [project.location, project.createdAt ?? project.age?.label]
          .filter(Boolean)
          .join(" · ");
        return (
          <li key={project.uri} className="explore-featured-card">
            <IntentLink href={projectHref(project)} className="explore-featured-link">
              <span className="explore-featured-media" aria-hidden>
                {project.imageUrl ? (
                  // biome-ignore lint/performance/noImgElement: indexed images come from many hosts
                  <img
                    src={project.imageUrl}
                    alt=""
                    loading="lazy"
                    className="explore-featured-img"
                  />
                ) : (
                  <ProjectCoverFallback title={project.title} seed={project.uri} />
                )}
              </span>
              <span className="explore-featured-scrim">
                <span className="explore-featured-owner" dir="auto">
                  {nameOf(project.author)}
                </span>
                <span className="explore-featured-copy">
                  <Heading level={3} size="heading" className="explore-featured-title" dir="auto">
                    {project.title}
                  </Heading>
                  {meta && (
                    <span className="explore-featured-meta" dir="auto">
                      {meta}
                    </span>
                  )}
                </span>
              </span>
            </IntentLink>
          </li>
        );
      })}
    </ul>
  );
}

/** Featured photo cards on their way for Explore All. */
export function ExploreFeaturedRowSkeleton({ count = 3 }: { count?: number }) {
  return (
    <div className="explore-featured-grid" aria-hidden>
      {skeletonSlots(count).map((slot) => (
        <div key={slot} className="explore-featured-card">
          <Skeleton variant="box" className="explore-featured-skeleton" />
        </div>
      ))}
    </div>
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
                  <OwnerPill
                    label={nameOf(project.author)}
                    isGroup={project.author.isOrganization}
                    className="work-gallery-owner-overlay"
                  />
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

function ProjectsTable({ projects }: { projects: ExploreProject[] }) {
  return (
    <Card variant="panel" className="work-table-card">
      <div className="work-table-scroll">
        <table className="work-table">
          <thead>
            <tr>
              <TableHeaderCell label="Project" />
              <TableHeaderCell label="Owner" />
              <TableHeaderCell label="Location" />
              <TableHeaderCell label="Published" alignEnd className="work-table-col-period" />
            </tr>
          </thead>
          <tbody>
            {projects.map((project) => {
              const thumbUrl = project.avatarUrl ?? project.imageUrl;
              return (
                <tr key={project.uri} className="work-table-row">
                  <td className="work-table-cell-project">
                    <IntentLink href={projectHref(project)} className="work-table-project-link">
                      <span className="work-table-thumb" aria-hidden>
                        {thumbUrl ? (
                          // biome-ignore lint/performance/noImgElement: indexed images come from many hosts
                          <img src={thumbUrl} alt="" loading="lazy" />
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
                      <OwnerPill
                        label={nameOf(project.author)}
                        isGroup={project.author.isOrganization}
                      />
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
              );
            })}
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

function AccountsTable({ accounts }: { accounts: ExploreAccount[] }) {
  return (
    <Card variant="panel" className="work-table-card">
      <div className="work-table-scroll">
        <table className="work-table">
          <thead>
            <tr>
              <TableHeaderCell label="Account" />
              <TableHeaderCell label="Username" />
              <TableHeaderCell label="Joined" alignEnd className="work-table-col-period" />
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
}: {
  kind: ExploreKind;
  items: ExploreItem[];
  view?: ExploreView;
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
      <ProjectsTable projects={items as ExploreProject[]} />
    );
  }

  return view === "gallery" ? (
    <AccountsGallery accounts={items as ExploreAccount[]} />
  ) : (
    <AccountsTable accounts={items as ExploreAccount[]} />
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
