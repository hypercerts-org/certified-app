// Lists of accounts as rows: avatar, name, a note, a date and an action.

import { IdentityRow, Skeleton, Text } from "@hypercerts-org/ui-react";
import { type HypercertsIcon, Users } from "@hypercerts-org/ui-react/icons";
import type { ReactNode } from "react";
import { toIdentityProps } from "@/components/accounts/actor";
import { getSkeletonKeys } from "@/components/records/cards";
import { Empty } from "@/components/ui/empty";
import { formatEndorsement } from "@/lib/format";
import { getActorHref } from "@/lib/navigation/routes";
import type { PeoplePage } from "@/server/hypercerts/queries";
import type { PersonRow } from "@/server/hypercerts/views";

/** One account's row: avatar, name and a line under it; its date and `action` at the end. */
export function PersonRowItem({ row, action }: { row: PersonRow; action?: ReactNode }) {
  return (
    <li className="people-row">
      <IdentityRow
        {...toIdentityProps(row.actor)}
        href={getActorHref(row.actor)}
        secondary={formatEndorsement(row)}
      />
      {(row.dateLabel || action) && (
        <span className="people-row-end">
          {row.dateLabel && <RowDate dateLabel={row.dateLabel} />}
          {action}
        </span>
      )}
    </li>
  );
}

/** A row's date, at its end. */
export function RowDate({ dateLabel: date }: { dateLabel: string }) {
  return (
    <Text as="span" size="body-sm" tone="muted" className="people-date">
      {date}
    </Text>
  );
}

/**
 * The rows themselves: also rendered in the browser, for lists that load
 * more (badge-holders.tsx), so they take only plain view models.
 */
export function PeopleRows({
  rows,
  action,
}: {
  rows: PersonRow[];
  /** Something at each row's end, after its date (an Unfollow button). */
  action?: (row: PersonRow) => ReactNode;
}) {
  return (
    <ul className="people-list divided">
      {rows.map((row) => (
        <PersonRowItem key={row.uri} row={row} action={action?.(row)} />
      ))}
    </ul>
  );
}

/** Accounts in rows (avatar, name, a note), each with its date on the right. */
export function PeopleList({
  page,
  empty,
  icon = Users,
}: {
  page: PeoplePage;
  empty: string;
  /** The empty list's icon: people for follows, a thumbs-up for endorsements. */
  icon?: HypercertsIcon;
}) {
  if (page.rows.length === 0) return <Empty icon={icon} title={empty} />;
  return (
    <>
      <PeopleRows rows={page.rows} />
      {page.more && (
        <Text size="body-sm" tone="muted">
          Showing the latest {page.rows.length}.
        </Text>
      )}
    </>
  );
}

/** Rows of accounts on their way: an avatar and a name with a line under it. */
export function PeopleListSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div className="people-list divided" aria-hidden>
      {getSkeletonKeys(rows).map((slot) => (
        <div key={slot} className="people-row">
          <div className="skeleton-identity">
            <Skeleton variant="box" className="skeleton-person-avatar" />
            <Skeleton variant="text" lines={2} className="record-row-text" />
          </div>
        </div>
      ))}
    </div>
  );
}
