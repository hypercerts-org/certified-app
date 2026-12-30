// A workspace's endorsements, after the staging redesign's Workspace →
// Endorsements: received (hidden ones included, tagged, with Hide/Show
// actions), given (with Revoke), and the endorsement lists the account keeps.

import { Avatar, Badge, Button, Card, Text } from "@hypercerts-org/ui-react";
import { ChevronRight, ListChecks, ThumbsUp } from "@hypercerts-org/ui-react/icons";
import type { ReactNode } from "react";
import { ActorName, toAvatarProps } from "@/components/accounts/actor";
import { PeopleListSkeleton } from "@/components/accounts/people-list";
import {
  EndorsementsHeaderAction,
  EndorsementVisibilityButton,
  GivenEndorsementRows,
  RevokeEndorsementButton,
} from "@/components/social/endorsement-controls";
import { Empty } from "@/components/ui/empty";
import { IntentLink } from "@/components/ui/intent-link";
import { formatCount, formatEndorsement, getActorName } from "@/lib/format";
import { getActorHref, getWorkspaceHref } from "@/lib/navigation/routes";
import type { Did } from "@/lib/records/identifiers";
import type { PeoplePage } from "@/server/hypercerts/queries";
import type { ListCard, PersonRow } from "@/server/hypercerts/views";

function EndorsementTableRow({
  row,
  status,
  action,
}: {
  row: PersonRow;
  status?: ReactNode;
  action: ReactNode;
}) {
  const { actor } = row;
  const secondary = formatEndorsement(row);
  return (
    <tr className="work-table-row">
      <td className="work-table-cell-project">
        <IntentLink href={getActorHref(actor)} className="work-table-project-link">
          <Avatar {...toAvatarProps(actor)} size="sm" />
          <span className="explore-account-table-text">
            <ActorName actor={actor} className="work-table-title" />
            {secondary && (
              <span className="explore-account-table-bio" dir="auto">
                {secondary}
              </span>
            )}
          </span>
        </IntentLink>
      </td>
      {status !== undefined && <td>{status}</td>}
      <td className="work-table-cell-period">
        {row.dateLabel ?? <span className="work-table-empty">–</span>}
      </td>
      <td className="work-table-cell-action">{action}</td>
    </tr>
  );
}

function More({ page }: { page: PeoplePage }) {
  return page.more ? (
    <Text size="body-sm" tone="muted">
      Showing the latest {page.rows.length}.
    </Text>
  ) : null;
}

/** Endorsements others gave the account, hidden ones tagged. */
export function ReceivedEndorsements({
  repo,
  page,
  profile,
}: {
  repo: Did;
  page: PeoplePage;
  profile: string;
}) {
  if (page.rows.length === 0) {
    return (
      <Empty
        icon={ThumbsUp}
        title="No endorsements received yet"
        description="When another account endorses yours, it shows here. You choose which ones show on your profile."
        action={
          <Button href={profile} variant="secondary" size="sm">
            View your profile
          </Button>
        }
      />
    );
  }
  return (
    <>
      <Card variant="panel" className="work-table-card">
        <div className="work-table-scroll">
          <table className="work-table">
            <thead>
              <tr>
                <th scope="col">
                  <span className="work-table-heading">Account</span>
                </th>
                <th scope="col">
                  <span className="work-table-heading">Status</span>
                </th>
                <th scope="col" className="work-table-col-period">
                  <span className="work-table-heading work-table-heading-end">Date</span>
                </th>
                <th scope="col" className="work-table-col-action">
                  <span className="work-table-heading work-table-heading-end">Action</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {page.rows.map((row) => (
                <EndorsementTableRow
                  key={row.uri}
                  row={row}
                  status={
                    row.hidden ? (
                      <Badge variant="tag">Hidden</Badge>
                    ) : (
                      <span className="work-table-status-muted">On profile</span>
                    )
                  }
                  action={
                    <EndorsementVisibilityButton
                      repo={repo}
                      awardUri={row.uri}
                      renderedHidden={Boolean(row.hidden)}
                    />
                  }
                />
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      <More page={page} />
    </>
  );
}

/** Endorsements the account gave, each row going as soon as it is revoked. */
export function GivenEndorsements({
  repo,
  page,
  listsByAward,
}: {
  repo: Did;
  page: PeoplePage;
  listsByAward?: ReadonlyMap<string, ReadonlyArray<{ rkey: string; title: string }>>;
}) {
  const empty = (
    <Empty
      icon={ThumbsUp}
      title="No endorsements given yet"
      description="Accounts you endorse show here."
    />
  );
  if (page.rows.length === 0) return empty;
  const listBase = `${getWorkspaceHref(repo)}/lists`;
  return (
    <>
      <GivenEndorsementRows
        empty={empty}
        rows={page.rows.map((row) => {
          const lists = listsByAward?.get(row.uri) ?? [];
          return {
            uri: row.uri,
            row: (
              <EndorsementTableRow
                key={row.uri}
                row={row}
                status={
                  lists.length > 0 ? (
                    <div className="work-table-lists">
                      {lists.map((list) => (
                        <IntentLink
                          key={list.rkey}
                          href={`${listBase}/${list.rkey}`}
                          className="work-table-list-pill"
                        >
                          <span className="work-table-list-pill-label" dir="auto">
                            {list.title}
                          </span>
                        </IntentLink>
                      ))}
                    </div>
                  ) : (
                    <span className="work-table-empty">–</span>
                  )
                }
                action={
                  <RevokeEndorsementButton
                    repo={repo}
                    awardUri={row.uri}
                    subjectDid={row.actor.did}
                    subjectName={getActorName(row.actor)}
                  />
                }
              />
            ),
          };
        })}
      />
      <More page={page} />
    </>
  );
}

/** Unified table of lists for Workspace → Recognition (Endorsement lists & Lists tabs). */
export function WorkspaceListsTable({
  lists,
  base,
  showType = false,
}: {
  lists: ListCard[];
  base: string;
  showType?: boolean;
}) {
  return (
    <Card variant="panel" className="work-table-card">
      <div className="work-table-scroll">
        <table className="work-table">
          <thead>
            <tr>
              <th scope="col">
                <span className="work-table-heading">List</span>
              </th>
              {showType && (
                <th scope="col">
                  <span className="work-table-heading">Type</span>
                </th>
              )}
              <th scope="col" className="work-table-col-period">
                <span className="work-table-heading work-table-heading-end">Items</span>
              </th>
              <th scope="col" className="work-table-col-chevron">
                <span className="visually-hidden">Open</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {lists.map((list) => (
              <tr key={list.uri} className="work-table-row">
                <td className="work-table-cell-project">
                  <IntentLink href={`${base}/${list.rkey}`} className="work-table-list-link">
                    <span className="work-table-title" dir="auto">
                      {list.title}
                    </span>
                    {list.summary && (
                      <span className="explore-account-table-bio" dir="auto">
                        {list.summary}
                      </span>
                    )}
                  </IntentLink>
                </td>
                {showType && (
                  <td>
                    <Badge variant="tag">{list.kind}</Badge>
                  </td>
                )}
                <td className="work-table-cell-period">
                  {list.itemCount === 1 ? "1 item" : `${formatCount(list.itemCount)} items`}
                </td>
                <td className="work-table-cell-chevron">
                  <IntentLink
                    href={`${base}/${list.rkey}`}
                    aria-label={`Open ${list.title}`}
                    tabIndex={-1}
                  >
                    <ChevronRight size={16} aria-hidden />
                  </IntentLink>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

/** The account's lists of endorsements, as a structured table leading to each list. */
export function EndorsementLists({ lists, base }: { lists: ListCard[]; base: string }) {
  return lists.length > 0 ? (
    <WorkspaceListsTable lists={lists} base={base} />
  ) : (
    <Empty
      icon={ListChecks}
      title="No endorsement lists yet"
      description="A list gathers endorsements to show together, like a set of references."
    />
  );
}

/** Shaped like four rows of accounts, so nothing moves when they arrive. */
export function EndorsementRowsSkeleton() {
  return <PeopleListSkeleton rows={4} />;
}

/** Top-right action for Workspace → Endorsements (Endorse someone / Create endorsement list). */
export function EndorsementsAction({ repo }: { repo: Did }) {
  return <EndorsementsHeaderAction repo={repo} />;
}
