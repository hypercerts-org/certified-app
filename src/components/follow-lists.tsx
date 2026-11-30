"use client";

// Paginated follower and following lists, shared by public profiles, projects,
// and workspaces: the first page renders on the server, later pages load with
// "Load more" from /api/follows. In the workspace (`actingAs`: the account the
// user acts as, when that is the workspace's), each following row includes the
// Following button to unfollow.

import { Heading, IdentityLink } from "@hypercerts-org/ui-react";
import { Users } from "lucide-react";
import { useCallback } from "react";
import { identityOf } from "@/components/actor";
import { Empty } from "@/components/empty";
import { LoadMoreFooter } from "@/components/load-more-footer";
import { PeopleRows } from "@/components/people-list";
import { FollowControl } from "@/components/profile-actions";
import { ProjectRow } from "@/components/records";
import type { ProjectFollowRow } from "@/lib/hypercerts/queries";
import type { Page, PersonRow } from "@/lib/hypercerts/views";
import { actorHref } from "@/lib/routes";
import { useCursorPages } from "@/lib/use-cursor-pages";

const personKey = (row: PersonRow) => row.uri;
const projectFollowKey = (row: ProjectFollowRow) => row.follow.uri;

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
}: {
  initial: Page<PersonRow>;
  target: FollowAccountsTarget;
  empty: string;
  actingAs?: string | null;
  path?: string;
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
  const { items, hasMore, loading, error, loadMore } = useCursorPages(initial, pageUrl, personKey);
  if (items.length === 0 && !hasMore) return <Empty icon={Users} title={empty} />;
  return (
    <div className="stack">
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
      <LoadMoreFooter error={error} hasMore={hasMore} loading={loading} onLoadMore={loadMore} />
    </div>
  );
}

/** The projects an account follows, paginated: each with its author, and Following to unfollow. */
export function FollowedProjects({
  initial,
  actor,
  actingAs,
  path,
}: {
  initial: Page<ProjectFollowRow>;
  actor: string;
  actingAs?: string | null;
  path: string;
}) {
  const pageUrl = useCallback(
    (cursor: string) => `/api/follows?${new URLSearchParams({ kind: "projects", actor, cursor })}`,
    [actor],
  );
  const { items, hasMore, loading, error, loadMore } = useCursorPages(
    initial,
    pageUrl,
    projectFollowKey,
  );
  return (
    <div className="stack">
      <ul className="people-list divided">
        {items.map((row) => (
          <li key={row.follow.uri} className="people-row">
            <ProjectRow
              project={row.project}
              end={
                <>
                  <IdentityLink
                    {...identityOf(row.author)}
                    href={actorHref(row.author)}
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
}: {
  did: string;
  accounts: Page<PersonRow>;
  projects: Page<ProjectFollowRow>;
  actingAs?: string | null;
  path: string;
}) {
  if (accounts.items.length === 0 && projects.items.length === 0) {
    return <Empty icon={Users} title="No accounts or projects followed yet" />;
  }
  const both = accounts.items.length > 0 && projects.items.length > 0;
  return (
    <div className="following-lists">
      {accounts.items.length > 0 && (
        <section className="following-list" aria-labelledby="following-accounts">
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
          />
        </section>
      )}
      {projects.items.length > 0 && (
        <section className="following-list" aria-labelledby="following-projects">
          {both && (
            <Heading level={2} size="heading" id="following-projects">
              Projects
            </Heading>
          )}
          <FollowedProjects initial={projects} actor={did} actingAs={actingAs} path={path} />
        </section>
      )}
    </div>
  );
}
