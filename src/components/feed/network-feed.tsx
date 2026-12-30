"use client";

// The Feed page's content: filters, grouped posts and Load more.

import {
  Avatar,
  AvatarStack,
  Button,
  Card,
  Checkbox,
  Eyebrow,
  LoadMoreSentinel,
  ResponsiveDialog,
  Skeleton,
  Text,
} from "@hypercerts-org/ui-react";
import { AlertCircle, Feed, Filter, Inbox } from "@hypercerts-org/ui-react/icons";
import { useInfiniteQuery } from "@tanstack/react-query";
import { Suspense, use, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toAvatarProps } from "@/components/accounts/actor";
import {
  Media,
  Name,
  Names,
  PageLink,
  Post,
  ProfileFeedSkeleton,
  RecordText,
} from "@/components/feed/profile-feed";
import { PostShareButton } from "@/components/profile/profile-actions";
import { getSkeletonKeys } from "@/components/records/cards";
import { CommentScope, PostCommentButton, PostCommentThread } from "@/components/social/comments";
import { PostReactions, ReactionScope } from "@/components/social/reaction-button";
import { Empty } from "@/components/ui/empty";
import { LoadMoreFooter } from "@/components/ui/load-more-footer";
import { PageHeader } from "@/components/ui/page-title";
import { getActorName } from "@/lib/format";
import { getGroupSettingsHref } from "@/lib/navigation/routes";
import { fetchJson, queryKeys, toFeedBatchData } from "@/lib/query-keys";
import {
  DEFAULT_FEED_KINDS,
  DEFAULT_ORGANIZATION_QUALITY,
  FEED_KIND_GROUPS,
  type FeedEventKind,
  type FeedKindGroupId,
  type GroupedFeedItem,
  groupNetworkFeed,
  type NetworkFeedEntry,
} from "@/lib/records/feed-grouping";
import type { Did } from "@/lib/records/identifiers";
import type { ActorCard, Page } from "@/server/hypercerts/views";

/** Whose feed it is: the signed-in account, or the group it acts as. */
export type FeedViewer = { viewerDid: Did; asGroup: boolean };

const VISIBLE_FEED_KINDS = new Set<string>(DEFAULT_FEED_KINDS);

/** Minimum visible grouped rows before auto-loading another page (absorbs endorsement bursts). */
const MIN_VISIBLE_ITEMS = 8;
const MAX_AUTO_LOADS = 6;

const ORGANIZATION_QUALITY_PARAM = [...DEFAULT_ORGANIZATION_QUALITY.allowed].sort().join(",");

function toggleInSet<T>(prev: ReadonlySet<T>, value: T): Set<T> {
  const next = new Set(prev);
  if (next.has(value)) next.delete(value);
  else next.add(value);
  return next;
}

function toEventKinds(selectedGroups: ReadonlySet<FeedKindGroupId>): FeedEventKind[] {
  if (selectedGroups.size === 0) return [];
  const kinds = new Set<FeedEventKind>();
  for (const group of FEED_KIND_GROUPS) {
    if (selectedGroups.has(group.id)) {
      for (const kind of group.kinds) kinds.add(kind);
    }
  }
  return [...kinds];
}

function NetworkFeedPost({ item }: { item: GroupedFeedItem }) {
  if (item.type === "endorsementGroup") {
    const shown = item.subjects.slice(0, 2);
    return (
      <Post
        who={item.actor}
        dateLabel={item.dateLabel}
        line={
          <>
            <Name actor={item.actor} /> endorsed{" "}
            <Names
              items={shown.map((subject) => <Name key={subject.did} actor={subject} />)}
              count={item.total}
            />
          </>
        }
        body={
          <AvatarStack avatars={item.subjects.map(toAvatarProps)} total={item.total} ring="panel" />
        }
      />
    );
  }

  const { entry } = item;
  switch (entry.kind) {
    case "collection":
    case "project-with-cert": {
      return (
        <Post
          who={entry.actor}
          dateLabel={entry.dateLabel}
          line={
            <>
              <Name actor={entry.actor} /> started a project
            </>
          }
          body={
            <RecordText href={entry.href} title={entry.title} meta={null} text={entry.summary} />
          }
          media={<Media href={entry.href} src={entry.imageUrl} />}
          actions={
            <>
              <PostCommentButton subject={entry.uri} />
              <PostReactions subject={entry.uri} />
              <PostShareButton path={entry.href} title={entry.title} what="Project link" />
            </>
          }
          footer={<PostCommentThread subject={entry.uri} />}
        />
      );
    }

    case "update": {
      const targetHref = entry.target?.href ?? null;
      return (
        <Post
          who={entry.actor}
          dateLabel={entry.dateLabel}
          line={
            <>
              <Name actor={entry.actor} /> posted an update
              {entry.target && (
                <>
                  {" on "}
                  <PageLink link={entry.target} />
                </>
              )}
            </>
          }
          body={
            entry.title || entry.summary ? (
              targetHref && entry.title ? (
                <RecordText
                  href={targetHref}
                  title={entry.title}
                  meta={null}
                  text={entry.summary}
                />
              ) : (
                <div className="post-record">
                  {entry.title && (
                    <Text tone="ink" className="post-title" dir="auto">
                      {entry.title}
                    </Text>
                  )}
                  {entry.summary && (
                    <Text className="clamp" dir="auto">
                      {entry.summary}
                    </Text>
                  )}
                </div>
              )
            ) : undefined
          }
          media={targetHref ? <Media href={targetHref} src={entry.imageUrl} /> : undefined}
          actions={
            <>
              <PostCommentButton subject={entry.uri} />
              <PostReactions subject={entry.uri} />
              {targetHref && (
                <PostShareButton
                  path={targetHref}
                  title={entry.title || entry.target?.title || "Update"}
                  what="Update link"
                />
              )}
            </>
          }
          footer={<PostCommentThread subject={entry.uri} />}
        />
      );
    }

    case "evaluation":
      return (
        <Post
          who={entry.actor}
          dateLabel={entry.dateLabel}
          line={
            <>
              <Name actor={entry.actor} /> evaluated{" "}
              {entry.target ? <PageLink link={entry.target} /> : "a record"}
            </>
          }
          body={
            entry.summary ? (
              <blockquote className="post-note" dir="auto">
                {entry.summary}
              </blockquote>
            ) : undefined
          }
          actions={
            <>
              <PostReactions subject={entry.uri} />
              {entry.target?.href && (
                <PostShareButton path={entry.target.href} title={entry.target.title} what="Link" />
              )}
            </>
          }
        />
      );

    case "measurement":
      return (
        <Post
          who={entry.actor}
          dateLabel={entry.dateLabel}
          line={
            <>
              <Name actor={entry.actor} /> recorded a measurement
              {entry.target && (
                <>
                  {" on "}
                  <PageLink link={entry.target} />
                </>
              )}
            </>
          }
          body={
            entry.metric ? (
              <Text size="body-sm" tone="muted" dir="auto">
                {entry.metric}
              </Text>
            ) : undefined
          }
          actions={
            <>
              <PostReactions subject={entry.uri} />
              {entry.target?.href && (
                <PostShareButton path={entry.target.href} title={entry.target.title} what="Link" />
              )}
            </>
          }
        />
      );

    case "endorsement":
      return (
        <Post
          who={entry.actor}
          dateLabel={entry.dateLabel}
          line={
            <>
              <Name actor={entry.actor} /> endorsed <Name actor={entry.subject} />
            </>
          }
        />
      );

    case "unknown":
      return (
        <Post
          who={entry.actor}
          dateLabel={entry.dateLabel}
          line={
            <>
              <Name actor={entry.actor} /> published a record
            </>
          }
        />
      );
  }
}

// Which trusted endorsers count: all of them, less the ones the viewer turned
// off (`excluded`). Kept as what is off, not what is on, so the filters work
// before the endorsers' list has loaded, and the default ("all") needs no list.

/** One endorser's row: its checkbox, picture, name and handle, cut off with an ellipsis. */
function EvaluatorRow({
  evaluator,
  checked,
  onToggle,
}: {
  evaluator: ActorCard;
  checked: boolean;
  onToggle: () => void;
}) {
  const name = getActorName(evaluator);
  return (
    <li className="feed-evaluator-row">
      <Checkbox
        align="center"
        checked={checked}
        onChange={onToggle}
        label={
          <span className="feed-evaluator-label">
            <Avatar {...toAvatarProps(evaluator)} size="sm" />
            <span className="feed-evaluator-text">
              <span className="ellipsis" dir="auto">
                {name}
              </span>
              {evaluator.handle && name !== `@${evaluator.handle}` && (
                <span className="feed-evaluator-handle ellipsis">@{evaluator.handle}</span>
              )}
            </span>
          </span>
        }
      />
    </li>
  );
}

/** The endorsers, once loaded (a Suspense boundary shows their skeleton until then). */
function EvaluatorList({
  evaluators,
  excluded,
  onToggle,
}: {
  evaluators: Promise<ActorCard[]>;
  excluded: ReadonlySet<string>;
  onToggle: (did: Did) => void;
}) {
  const trustedList = use(evaluators);
  if (trustedList.length === 0) {
    return (
      <Text size="body-sm" tone="muted">
        No trusted endorsers right now.
      </Text>
    );
  }
  return (
    <ul className="feed-filter-list">
      {trustedList.map((evaluator) => (
        <EvaluatorRow
          key={evaluator.did}
          evaluator={evaluator}
          checked={!excluded.has(evaluator.did)}
          onToggle={() => onToggle(evaluator.did)}
        />
      ))}
    </ul>
  );
}

/** Endorser rows on their way: a checkbox, a picture and two lines each. */
function EvaluatorListSkeleton() {
  return (
    <ul className="feed-filter-list" aria-hidden>
      {getSkeletonKeys(5).map((slot) => (
        <li key={slot} className="feed-evaluator-row">
          <span className="feed-evaluator-label">
            <Skeleton variant="box" className="feed-evaluator-check-skeleton" />
            <Skeleton variant="circle" className="feed-evaluator-avatar-skeleton" />
            <Skeleton variant="text" lines={2} className="feed-evaluator-text-skeleton" />
          </span>
        </li>
      ))}
    </ul>
  );
}

/** "None" turns every endorser off, so it needs the list; "All" doesn't. */
function NoneLink({
  evaluators,
  onExclude,
}: {
  evaluators: Promise<ActorCard[]>;
  onExclude: (dids: Did[]) => void;
}) {
  const trustedList = use(evaluators);
  return (
    <button
      type="button"
      className="feed-filter-link"
      onClick={() => onExclude(trustedList.map((e) => e.did))}
    >
      None
    </button>
  );
}

type FilterPanelProps = {
  evaluators: Promise<ActorCard[]>;
  excluded: ReadonlySet<string>;
  onToggleEvaluator: (did: Did) => void;
  onSetExcluded: (dids: Did[]) => void;
};

/**
 * The feed's filters. Everything here shows at once; only the endorsers'
 * list waits for its data, in its own boundary.
 */
function FilterPanel({ evaluators, excluded, onToggleEvaluator, onSetExcluded }: FilterPanelProps) {
  return (
    <div className="feed-filters">
      <section className="feed-filter-group">
        <div className="feed-filter-head">
          <Eyebrow as="p">Trusted endorsers</Eyebrow>
          <div className="feed-filter-links">
            {excluded.size > 0 ? (
              <button type="button" className="feed-filter-link" onClick={() => onSetExcluded([])}>
                All
              </button>
            ) : (
              <Suspense fallback={null}>
                <NoneLink evaluators={evaluators} onExclude={onSetExcluded} />
              </Suspense>
            )}
          </div>
        </div>
        <Text size="body-sm" tone="muted">
          Include accounts endorsed by these organizations.
        </Text>
        <Suspense fallback={<EvaluatorListSkeleton />}>
          <EvaluatorList evaluators={evaluators} excluded={excluded} onToggle={onToggleEvaluator} />
        </Suspense>
      </section>
    </div>
  );
}

type FeedFilters = {
  excludedParam: string;
  kindsParam: string;
  isDefault: boolean;
  onReset: () => void;
};

/**
 * The feed itself: the server's first page (for the default filters), then
 * pages from /api/feed as the filters change or the reader scrolls. Inside a
 * Suspense boundary: until the viewer and the first page are known, the
 * timeline's skeleton shows.
 */
function FeedList({
  viewer,
  firstPage,
  filters,
}: {
  viewer: Promise<FeedViewer | null>;
  firstPage: Promise<Page<NetworkFeedEntry> | null>;
  filters: FeedFilters;
}) {
  const currentViewer = use(viewer);
  const first = use(firstPage);
  const viewerDid = currentViewer?.viewerDid ?? null;
  const { excludedParam, kindsParam, isDefault } = filters;

  const buildUrl = useCallback(
    (cursor?: string) => {
      const query = new URLSearchParams();
      if (excludedParam) query.set("excludeEvaluators", excludedParam);
      if (kindsParam) query.set("kinds", kindsParam);
      if (cursor) query.set("cursor", cursor);
      return `/api/feed?${query.toString()}`;
    },
    [excludedParam, kindsParam],
  );

  const query = useInfiniteQuery<Page<NetworkFeedEntry>, Error>({
    queryKey: queryKeys.networkFeed(
      viewerDid,
      excludedParam,
      ORGANIZATION_QUALITY_PARAM,
      DEFAULT_ORGANIZATION_QUALITY.includeUnrated,
      kindsParam,
    ),
    queryFn: ({ pageParam, signal }) =>
      fetchJson<Page<NetworkFeedEntry>>(buildUrl(pageParam as string | undefined), { signal }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) => lastPage.cursor ?? undefined,
    initialData: isDefault && first ? { pages: [first], pageParams: [undefined] } : undefined,
    enabled: Boolean(currentViewer),
    staleTime: 60_000,
  });

  const entries = useMemo(() => {
    const seen = new Set<string>();
    const entries: NetworkFeedEntry[] = [];
    for (const page of query.data?.pages ?? []) {
      for (const entry of page.items) {
        if (!VISIBLE_FEED_KINDS.has(entry.kind) || seen.has(entry.uri)) continue;
        seen.add(entry.uri);
        entries.push(entry);
      }
    }
    return entries;
  }, [query.data]);

  const grouped = useMemo(() => groupNetworkFeed(entries), [entries]);
  const feed = useMemo(
    () => (viewerDid ? toFeedBatchData(entries, viewerDid, query.dataUpdatedAt) : undefined),
    [entries, viewerDid, query.dataUpdatedAt],
  );

  // Auto-load additional pages when endorsement bursts collapse a page into
  // too few visible cards, capped at MAX_AUTO_LOADS per filter combination.
  const autoLoadsRef = useRef({ key: "", count: 0 });
  const filterKey = `${viewerDid}|${excludedParam}|${kindsParam}`;
  useEffect(() => {
    if (autoLoadsRef.current.key !== filterKey) {
      autoLoadsRef.current = { key: filterKey, count: 0 };
    }
    if (
      query.isPending ||
      query.isFetchingNextPage ||
      query.isFetchNextPageError ||
      !query.hasNextPage
    ) {
      return;
    }
    if (grouped.length >= MIN_VISIBLE_ITEMS || autoLoadsRef.current.count >= MAX_AUTO_LOADS) return;
    autoLoadsRef.current.count += 1;
    void query.fetchNextPage();
  }, [
    filterKey,
    grouped.length,
    query.isPending,
    query.isFetchingNextPage,
    query.isFetchNextPageError,
    query.hasNextPage,
    query.fetchNextPage,
  ]);

  const syncHref = currentViewer?.asGroup
    ? `${getGroupSettingsHref(currentViewer.viewerDid)}#social-graph`
    : "/settings#social-graph";

  if (!currentViewer || (query.isError && grouped.length === 0)) {
    return (
      <Empty
        icon={AlertCircle}
        title="Couldn't load the feed"
        description="The feed service didn't respond. Try again in a moment."
        action={
          currentViewer ? (
            <Button variant="secondary" size="sm" onClick={() => void query.refetch()}>
              Try again
            </Button>
          ) : undefined
        }
      />
    );
  }
  if (query.isPending) return <ProfileFeedSkeleton />;
  if (grouped.length === 0) {
    return !isDefault ? (
      <Empty
        icon={Inbox}
        title="Nothing matches your filters"
        description="No recent projects, updates, or endorsements pass the filters you set."
        action={
          <Button variant="secondary" size="sm" onClick={filters.onReset}>
            Reset filters
          </Button>
        }
      />
    ) : (
      <Empty
        icon={Feed}
        title="Your feed is quiet"
        description="Follow accounts on Explore, or import your Bluesky follows in Settings, to see new work here."
        action={
          <div className="feed-empty-actions">
            <Button href="/explore/accounts" variant="primary" size="sm">
              Find accounts
            </Button>
            <Button href={syncHref} variant="secondary" size="sm">
              Sync Bluesky follows
            </Button>
          </div>
        }
      />
    );
  }
  const commentSubjects = grouped.flatMap((item) =>
    item.type === "entry" &&
    (item.entry.kind === "cert" ||
      item.entry.kind === "collection" ||
      item.entry.kind === "project-with-cert" ||
      item.entry.kind === "update")
      ? [item.entry.uri]
      : [],
  );
  const reactionSubjects = grouped.flatMap((item) =>
    item.type === "entry" && item.entry.kind !== "endorsement" && item.entry.kind !== "unknown"
      ? [item.entry.uri]
      : [],
  );
  const nextPage = {
    onLoadMore: () => void query.fetchNextPage(),
    loading: query.isFetchingNextPage,
    hasMore: query.hasNextPage,
  };
  return (
    // Start with Views data. Incomplete batches fall back to the social endpoints.
    <ReactionScope key={filterKey} subjects={reactionSubjects} feed={feed}>
      <CommentScope subjects={commentSubjects} feed={feed}>
        <div className="stack">
          <ul className="post-feed">
            {grouped.map((item) => (
              <NetworkFeedPost key={item.key} item={item} />
            ))}
          </ul>
          {query.isFetchNextPageError ? (
            <LoadMoreFooter {...nextPage} error="Couldn't load more items. Try again." />
          ) : (
            <LoadMoreSentinel {...nextPage} label="Load more" />
          )}
        </div>
      </CommentScope>
    </ReactionScope>
  );
}

/**
 * The network feed page. Its frame shows at once (the title, the content-type
 * chips, the filters); two parts load on their own, each with a skeleton
 * shaped like it: the feed, and the list of trusted endorsers.
 */
export function NetworkFeed({
  viewer,
  evaluators,
  firstPage,
}: {
  viewer: Promise<FeedViewer | null>;
  evaluators: Promise<ActorCard[]>;
  firstPage: Promise<Page<NetworkFeedEntry> | null>;
}) {
  const [excluded, setExcluded] = useState<Set<string>>(() => new Set());
  const [kindGroups, setKindGroups] = useState<Set<FeedKindGroupId>>(() => new Set());
  const [filtersOpen, setFiltersOpen] = useState(false);

  const isDefaultFilters = kindGroups.size === 0 && excluded.size === 0;
  const changedCount = kindGroups.size + excluded.size;

  const resetFilters = useCallback(() => {
    setExcluded(new Set());
    setKindGroups(new Set());
  }, []);

  const toggleEvaluator = useCallback((did: Did) => {
    setExcluded((prev) => toggleInSet(prev, did));
  }, []);

  const toggleKindGroup = useCallback((id: FeedKindGroupId) => {
    setKindGroups((prev) => toggleInSet(prev, id));
  }, []);

  const filters: FeedFilters = {
    excludedParam: [...excluded].sort().join(","),
    kindsParam: toEventKinds(kindGroups).sort().join(","),
    isDefault: isDefaultFilters,
    onReset: resetFilters,
  };

  const filterPanelProps: FilterPanelProps = {
    evaluators,
    excluded,
    onToggleEvaluator: toggleEvaluator,
    onSetExcluded: (dids) => setExcluded(new Set(dids)),
  };

  return (
    <div className="page feed-page">
      <PageHeader
        title="Feed"
        compactOnPhone
        actions={
          <Button
            variant="secondary"
            size="sm"
            className="feed-filters-trigger"
            onClick={() => setFiltersOpen(true)}
            aria-haspopup="dialog"
            aria-expanded={filtersOpen}
          >
            <Filter size={15} aria-hidden />
            {changedCount > 0 ? `Filters · ${changedCount}` : "Filters"}
          </Button>
        }
      />

      <fieldset className="feed-kind-bar">
        <legend className="visually-hidden">Filter by content type</legend>
        <button
          type="button"
          className="feed-kind-chip"
          aria-pressed={kindGroups.size === 0}
          onClick={() => setKindGroups(new Set())}
        >
          All
        </button>
        {FEED_KIND_GROUPS.map((group) => (
          <button
            key={group.id}
            type="button"
            className="feed-kind-chip"
            aria-pressed={kindGroups.has(group.id)}
            onClick={() => toggleKindGroup(group.id)}
          >
            {group.label}
          </button>
        ))}
      </fieldset>

      <div className="feed-layout">
        <div className="feed-main">
          <Suspense fallback={<ProfileFeedSkeleton />}>
            <FeedList viewer={viewer} firstPage={firstPage} filters={filters} />
          </Suspense>
        </div>

        <aside className="feed-rail" aria-label="Feed filters">
          <Card variant="panel" className="feed-rail-card">
            <FilterPanel {...filterPanelProps} />
          </Card>
        </aside>
      </div>

      <ResponsiveDialog
        open={filtersOpen}
        onClose={() => setFiltersOpen(false)}
        title="Feed filters"
        size="sm"
        footer={
          <Button variant="primary" onClick={() => setFiltersOpen(false)}>
            Done
          </Button>
        }
      >
        <FilterPanel {...filterPanelProps} />
      </ResponsiveDialog>
    </div>
  );
}
