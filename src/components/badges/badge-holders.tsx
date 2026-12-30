"use client";

// A badge's holders, a page at a time: the first rendered on the server, the
// rest loaded with "Load more" from /api/badges/holders. A holder is an
// account, or a record the badge went to (a project, an activity), each as
// the app shows it everywhere, with the award's date at the end.

import { IdentityLink } from "@hypercerts-org/ui-react";
import { Badge } from "@hypercerts-org/ui-react/icons";
import { useCallback } from "react";
import { toIdentityProps } from "@/components/accounts/actor";
import { PersonRowItem, RowDate } from "@/components/accounts/people-list";
import { ActivityRow, ProjectRow } from "@/components/records/records";
import { Empty } from "@/components/ui/empty";
import { LoadMoreFooter } from "@/components/ui/load-more-footer";
import { useCursorPages } from "@/hooks/use-cursor-pages";
import { getActorHref } from "@/lib/navigation/routes";
import type { BadgeHolder } from "@/server/hypercerts/queries";
import type { Page } from "@/server/hypercerts/views";

const getHolderKey = (holder: BadgeHolder) => holder.uri;

function HolderRow({ holder }: { holder: BadgeHolder }) {
  if (holder.kind === "account") return <PersonRowItem row={holder.row} />;
  const { item, dateLabel: date } = holder;
  const author = item.kind === "project" ? item.author : item.activity.author;
  const end = (
    <>
      {author && (
        <IdentityLink
          {...toIdentityProps(author)}
          href={getActorHref(author)}
          className="list-item-who"
        />
      )}
      {date && <RowDate dateLabel={date} />}
    </>
  );
  return (
    <li className="people-row">
      {item.kind === "project" ? (
        <ProjectRow project={item.project} end={end} />
      ) : (
        <ActivityRow activity={item.activity} end={end} />
      )}
    </li>
  );
}

export function BadgeHolderList({
  badge,
  response,
  initial,
  empty,
}: {
  badge: string;
  response: "accepted" | "unanswered";
  initial: Page<BadgeHolder>;
  empty: string;
}) {
  const pageUrl = useCallback(
    (cursor: string) => `/api/badges/holders?${new URLSearchParams({ badge, response, cursor })}`,
    [badge, response],
  );
  const { items, hasMore, loading, error, loadMore } = useCursorPages(
    initial,
    pageUrl,
    getHolderKey,
  );
  if (items.length === 0 && !hasMore) return <Empty icon={Badge} title={empty} />;
  return (
    <div className="stack">
      <ul className="people-list divided">
        {items.map((holder) => (
          <HolderRow key={holder.uri} holder={holder} />
        ))}
      </ul>
      <LoadMoreFooter error={error} hasMore={hasMore} loading={loading} onLoadMore={loadMore} />
    </div>
  );
}
