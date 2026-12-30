"use client";

// Paginated follower and following lists, shared by public profiles, projects,
// and workspaces: the first page renders on the server, later pages load with
// "Load more" from /api/follows. In the workspace (`actingAs`: the account the
// user acts as, when that is the workspace's), each following row includes the
// Following button to unfollow, and `variant="table"` renders the Swiss Folio
// table used across Recognition.

import {
  Avatar,
  Card,
  Heading,
  IdentityLink,
  type LinkComponentProps,
  UIProvider,
} from "@hypercerts-org/ui-react";
import { Folder, Users } from "@hypercerts-org/ui-react/icons";
import { type ReactNode, useCallback } from "react";
import {
  ActorHandle,
  ActorName,
  toAvatarProps,
  toIdentityProps,
} from "@/components/accounts/actor";
import { PeopleRows } from "@/components/accounts/people-list";
import { FollowControl } from "@/components/profile/profile-actions";
import { ProjectRow } from "@/components/records/records";
import { Empty } from "@/components/ui/empty";
import { IntentLink } from "@/components/ui/intent-link";
import { LoadMoreFooter } from "@/components/ui/load-more-footer";
import { useCursorPages } from "@/hooks/use-cursor-pages";
import { getActorHref, getProjectHref } from "@/lib/navigation/routes";
import type { Did } from "@/lib/records/identifiers";
import type { ProjectFollowRow } from "@/server/hypercerts/queries";
import type { Page, PersonRow } from "@/server/hypercerts/views";

function NofollowLink(props: LinkComponentProps) {
  return <IntentLink {...props} rel="nofollow" />;
}

/**
 * The toolkit's links within (IdentityRow, IdentityLink) with rel="nofollow":
 * a profile's lists of follows reach any account on the network, most with
 * nothing on Certified, so search engines aren't asked to follow them.
 */
export function NofollowLinks({ children }: { children: ReactNode }) {
  return <UIProvider link={NofollowLink}>{children}</UIProvider>;
}

const getPersonKey = (row: PersonRow) => row.uri;
const getProjectFollowKey = (row: ProjectFollowRow) => row.follow.uri;

type FollowAccountsTarget =
  | { kind: "followers" | "following"; actor: string }
  | { kind: "project-followers"; entity: string };

/** Paginated account rows for followers, following, or project followers. */
export function FollowAccountsList({
  initial,
  target,
  empty,
  actingAs,
  path,
  variant = "list",
}: {
  initial: Page<PersonRow>;
  target: FollowAccountsTarget;
  empty: string;
  actingAs?: Did | null;
  path?: string;
  variant?: "list" | "table";
}) {
  const kind = target.kind;
  const id = target.kind === "project-followers" ? target.entity : target.actor;
  const pageUrl = useCallback(
    (cursor: string) => {
      const params =
        kind === "project-followers"
          ? new URLSearchParams({ kind, entity: id, cursor })
          : new URLSearchParams({ kind, actor: id, cursor });
      return `/api/follows?${params}`;
    },
    [kind, id],
  );
  const { items, hasMore, loading, error, loadMore } = useCursorPages(
    initial,
    pageUrl,
    getPersonKey,
  );
  if (items.length === 0 && !hasMore) return <Empty icon={Users} title={empty} />;

  const showAction = Boolean(actingAs && path);

  return (
    <div className="stack">
      {variant === "table" ? (
        <Card variant="panel" className="work-table-card">
          <div className="work-table-scroll">
            <table className="work-table">
              <thead>
                <tr>
                  <th scope="col">
                    <span className="work-table-heading">Account</span>
                  </th>
                  <th scope="col">
                    <span className="work-table-heading">Username</span>
                  </th>
                  <th scope="col" className="work-table-col-period">
                    <span className="work-table-heading work-table-heading-end">Followed</span>
                  </th>
                  {showAction && (
                    <th scope="col" className="work-table-col-action">
                      <span className="work-table-heading work-table-heading-end">Action</span>
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {items.map((row) => (
                  <tr key={row.uri} className="work-table-row">
                    <td className="work-table-cell-project">
                      <IntentLink
                        href={getActorHref(row.actor)}
                        className="work-table-project-link"
                      >
                        <Avatar {...toAvatarProps(row.actor)} size="sm" />
                        <span className="explore-account-table-text">
                          <ActorName actor={row.actor} className="work-table-title" />
                          {row.actor.description && (
                            <span className="explore-account-table-bio" dir="auto">
                              {row.actor.description}
                            </span>
                          )}
                        </span>
                      </IntentLink>
                    </td>
                    <td className="work-table-cell-location">
                      {row.actor.handle ? (
                        <ActorHandle actor={row.actor} />
                      ) : (
                        <span className="work-table-empty">–</span>
                      )}
                    </td>
                    <td className="work-table-cell-period">
                      {row.dateLabel ?? <span className="work-table-empty">–</span>}
                    </td>
                    {showAction && actingAs && path && (
                      <td className="work-table-cell-action">
                        <FollowControl
                          subject={row.actor.did}
                          path={path}
                          actor={actingAs}
                          follow={row.follow ?? null}
                        />
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      ) : (
        <PeopleRows
          rows={items}
          action={
            actingAs && path
              ? (row) => (
                  <FollowControl
                    subject={row.actor.did}
                    path={path}
                    actor={actingAs}
                    follow={row.follow ?? null}
                  />
                )
              : undefined
          }
        />
      )}
      <LoadMoreFooter error={error} hasMore={hasMore} loading={loading} onLoadMore={loadMore} />
    </div>
  );
}

/** The projects an account follows, paginated: each with its author, and Following to unfollow. */
function FollowedProjects({
  initial,
  actor,
  actingAs,
  path,
  variant = "list",
}: {
  initial: Page<ProjectFollowRow>;
  actor: string;
  actingAs?: Did | null;
  path: string;
  variant?: "list" | "table";
}) {
  const pageUrl = useCallback(
    (cursor: string) => `/api/follows?${new URLSearchParams({ kind: "projects", actor, cursor })}`,
    [actor],
  );
  const { items, hasMore, loading, error, loadMore } = useCursorPages(
    initial,
    pageUrl,
    getProjectFollowKey,
  );
  return (
    <div className="stack">
      {variant === "table" ? (
        <Card variant="panel" className="work-table-card">
          <div className="work-table-scroll">
            <table className="work-table">
              <thead>
                <tr>
                  <th scope="col">
                    <span className="work-table-heading">Project</span>
                  </th>
                  <th scope="col">
                    <span className="work-table-heading">Owner</span>
                  </th>
                  {actingAs && (
                    <th scope="col" className="work-table-col-action">
                      <span className="work-table-heading work-table-heading-end">Action</span>
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {items.map((row) => (
                  <tr key={row.follow.uri} className="work-table-row">
                    <td className="work-table-cell-project">
                      <IntentLink
                        href={getProjectHref(row.project)}
                        className="work-table-project-link"
                      >
                        <span className="work-table-thumb" aria-hidden>
                          {row.project.coverUrl ? (
                            // biome-ignore lint/performance/noImgElement: indexed images come from many hosts
                            <img src={row.project.coverUrl} alt="" loading="lazy" />
                          ) : (
                            <Folder size={16} strokeWidth={1.5} />
                          )}
                        </span>
                        <span className="work-table-title" dir="auto">
                          {row.project.title}
                        </span>
                      </IntentLink>
                    </td>
                    <td className="work-table-cell-owner">
                      <IdentityLink
                        {...toIdentityProps(row.author)}
                        href={getActorHref(row.author)}
                        className="list-item-who"
                      />
                    </td>
                    {actingAs && (
                      <td className="work-table-cell-action">
                        <FollowControl
                          subject={row.project.uri}
                          path={path}
                          actor={actingAs}
                          follow={row.follow}
                        />
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      ) : (
        <ul className="people-list divided">
          {items.map((row) => (
            <li key={row.follow.uri} className="people-row">
              <ProjectRow
                project={row.project}
                rel="nofollow"
                end={
                  <>
                    <IdentityLink
                      {...toIdentityProps(row.author)}
                      href={getActorHref(row.author)}
                      className="list-item-who"
                    />
                    {actingAs && (
                      <FollowControl
                        subject={row.project.uri}
                        path={path}
                        actor={actingAs}
                        follow={row.follow}
                      />
                    )}
                  </>
                }
              />
            </li>
          ))}
        </ul>
      )}
      <LoadMoreFooter error={error} hasMore={hasMore} loading={loading} onLoadMore={loadMore} />
    </div>
  );
}

/**
 * Accounts, then projects. With nothing followed at all, one empty state;
 * otherwise each kind under its heading when both are there, each with Load more.
 */
export function FollowingLists({
  did,
  accounts,
  projects,
  actingAs,
  path,
  variant = "list",
}: {
  did: Did;
  accounts: Page<PersonRow>;
  projects: Page<ProjectFollowRow>;
  actingAs?: Did | null;
  path: string;
  variant?: "list" | "table";
}) {
  if (accounts.items.length === 0 && projects.items.length === 0) {
    return <Empty icon={Users} title="No accounts or projects followed yet" />;
  }
  const both = accounts.items.length > 0 && projects.items.length > 0;
  return (
    <div className="following-lists">
      {accounts.items.length > 0 && (
        <section
          className="following-list"
          aria-labelledby={both ? "following-accounts" : undefined}
        >
          {both && (
            <Heading level={2} size="heading" id="following-accounts">
              Accounts
            </Heading>
          )}
          <FollowAccountsList
            initial={accounts}
            target={{ kind: "following", actor: did }}
            empty="No accounts followed yet"
            actingAs={actingAs}
            path={path}
            variant={variant}
          />
        </section>
      )}
      {projects.items.length > 0 && (
        <section
          className="following-list"
          aria-labelledby={both ? "following-projects" : undefined}
        >
          {both && (
            <Heading level={2} size="heading" id="following-projects">
              Projects
            </Heading>
          )}
          <FollowedProjects
            initial={projects}
            actor={did}
            actingAs={actingAs}
            path={path}
            variant={variant}
          />
        </section>
      )}
    </div>
  );
}
