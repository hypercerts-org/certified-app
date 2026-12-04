"use client";

import {
  Avatar,
  AvatarStack,
  Button,
  Card,
  Checkbox,
  ErrorMessage,
  Eyebrow,
  LoadMoreSentinel,
  ResponsiveDialog,
  Skeleton,
  Text,
} from "@hypercerts-org/ui-react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { AlertCircle, Filter, Inbox, Newspaper } from "lucide-react";
import { Suspense, use, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { avatarOf } from "@/components/actor";
import { skeletonSlots } from "@/components/cards";
import { CommentScope, PostCommentButton, PostCommentThread } from "@/components/comments";
import { Empty } from "@/components/empty";
import { LikeScope, PostLikeButton } from "@/components/like-button";
import { PageHeader } from "@/components/page-title";
import { PostShareButton } from "@/components/profile-actions";
import {
  Media,
  Name,
  Names,
  PageLink,
  Post,
  ProfileFeedSkeleton,
  RecordText,
} from "@/components/profile-feed";
import { PostRepostButton, RepostScope } from "@/components/repost-button";
import {
  DEFAULT_FEED_KINDS,
  DEFAULT_ORG_QUALITY,
  FEED_KIND_GROUPS,
  type FeedEventKind,
  type FeedKindGroupId,
  type GroupedFeedItem,
  groupNetworkFeed,
  type NetworkFeedEntry,
} from "@/lib/feed-grouping";
import { nameOf } from "@/lib/format";
import type { ActorCard, Page } from "@/lib/hypercerts/views";
import { fetchJson, queryKeys } from "@/lib/query-keys";
import { groupSettingsHref } from "@/lib/routes";

/** Whose feed it is: the signed-in account, or the group it acts as. */
export type FeedViewer = { viewerDid: string; asGroup: boolean };

const VISIBLE_FEED_KINDS = new Set<string>(DEFAULT_FEED_KINDS);

const FEED_DESCRIPTION =
  "New projects, updates and endorsements from accounts you follow and your trusted endorsers.";
const FEED_DESCRIPTION_GROUP =
  "New projects, updates and endorsements from accounts this organization follows and this organization's trusted endorsers.";

/** Minimum visible grouped rows before auto-loading another page (absorbs endorsement bursts). */
const MIN_VISIBLE_ITEMS = 8;
const MAX_AUTO_LOADS = 6;

const DEFAULT_ORG_QUALITY_PARAM = [...DEFAULT_ORG_QUALITY.allowed].sort().join(",");

function toggleInSet<T>(prev: ReadonlySet<T>, value: T): Set<T> {
  const next = new Set(prev);
  if (next.has(value)) next.delete(value);
  else next.add(value);
  return next;
}

function resolveKinds(selectedGroups: ReadonlySet<FeedKindGroupId>): FeedEventKind[] {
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
        date={item.date}
        line={
          <>
            <Name actor={item.actor} /> endorsed{" "}
            <Names
              items={shown.map((subject) => <Name key={subject.did} actor={subject} />)}
              count={item.subjects.length}
            />
          </>
        }
        body={
          <AvatarStack
            avatars={item.subjects.map(avatarOf)}
            total={item.subjects.length}
            ring="panel"
          />
        }
      />
    );
  }

  const { entry } = item;
  switch (entry.kind) {
    case "collection.create":
    case "project.created_with_cert": {
      return (
        <Post
          who={entry.actor}
          date={entry.date}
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
              <PostRepostButton subject={entry.uri} />
              <PostLikeButton subject={entry.uri} />
              <PostShareButton path={entry.href} title={entry.title} what="Project link" />
            </>
          }
          footer={<PostCommentThread subject={entry.uri} />}
        />
      );
    }

    case "update.create": {
      const targetHref = entry.target?.href ?? null;
      return (
        <Post
          who={entry.actor}
          date={entry.date}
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
              <PostRepostButton subject={entry.uri} />
              <PostLikeButton subject={entry.uri} />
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

    case "evaluation.create":
      return (
        <Post
          who={entry.actor}
          date={entry.date}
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
              <PostRepostButton subject={entry.uri} />
              <PostLikeButton subject={entry.uri} />
              {entry.target?.href && (
                <PostShareButton path={entry.target.href} title={entry.target.title} what="Link" />
              )}
            </>
          }
        />
      );

    case "measurement.create":
      return (
        <Post
          who={entry.actor}
          date={entry.date}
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
              <PostRepostButton subject={entry.uri} />
              <PostLikeButton subject={entry.uri} />
              {entry.target?.href && (
                <PostShareButton path={entry.target.href} title={entry.target.title} what="Link" />
              )}
            </>
          }
        />
      );

    case "endorsement.award":
      return (
        <Post
          who={entry.actor}
          date={entry.date}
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
          date={entry.date}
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
  const name = nameOf(evaluator);
  return (
    <li className="feed-evaluator-row">
      <Checkbox
        align="center"
        checked={checked}
        onChange={onToggle}
        label={
          <span className="feed-evaluator-label">
            <Avatar {...avatarOf(evaluator)} size="sm" />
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
  onToggle: (did: string) => void;
}) {
  const list = use(evaluators);
  if (list.length === 0) {
    return (
      <Text size="body-sm" tone="muted">
        No trusted endorsers right now.
      </Text>
    );
  }
  return (
    <ul className="feed-filter-list">
      {list.map((evaluator) => (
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
      {skeletonSlots(5).map((slot) => (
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
  onExclude: (dids: string[]) => void;
}) {
  const list = use(evaluators);
  return (
    <button
      type="button"
      className="feed-filter-link"
      onClick={() => onExclude(list.map((e) => e.did))}
    >
      None
    </button>
  );
}

type FilterPanelProps = {
  evaluators: Promise<ActorCard[]>;
  excluded: ReadonlySet<string>;
  onToggleEvaluator: (did: string) => void;
  onSetExcluded: (dids: string[]) => void;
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

/** The header's line: whose follows the feed draws on, once the viewer is known. */
function FeedDescription({ viewer }: { viewer: Promise<FeedViewer | null> }) {
  return use(viewer)?.asGroup ? FEED_DESCRIPTION_GROUP : FEED_DESCRIPTION;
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
  const v = use(viewer);
  const first = use(firstPage);
  const viewerDid = v?.viewerDid ?? "";
  const { excludedParam, kindsParam, isDefault } = filters;

  const buildUrl = useCallback(
    (cursor?: string) => {
      const qs = new URLSearchParams();
      if (excludedParam) qs.set("excludeEvaluators", excludedParam);
      if (kindsParam) qs.set("kinds", kindsParam);
      if (cursor) qs.set("cursor", cursor);
      return `/api/feed?${qs.toString()}`;
    },
    [excludedParam, kindsParam],
  );

  const query = useInfiniteQuery<Page<NetworkFeedEntry>, Error>({
    queryKey: queryKeys.networkFeed(
      viewerDid,
      excludedParam,
      DEFAULT_ORG_QUALITY_PARAM,
      DEFAULT_ORG_QUALITY.includeUnrated,
      kindsParam,
    ),
    queryFn: ({ pageParam, signal }) =>
      fetchJson<Page<NetworkFeedEntry>>(buildUrl(pageParam as string | undefined), { signal }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) => lastPage.cursor ?? undefined,
    initialData: isDefault && first ? { pages: [first], pageParams: [undefined] } : undefined,
    enabled: Boolean(v),
    staleTime: 60_000,
  });

  const entries = useMemo(() => {
    const seen = new Set<string>();
    const out: NetworkFeedEntry[] = [];
    for (const page of query.data?.pages ?? []) {
      for (const entry of page.items) {
        if (!VISIBLE_FEED_KINDS.has(entry.kind)) continue;
        if (seen.has(entry.uri)) continue;
        seen.add(entry.uri);
        out.push(entry);
      }
    }
    return out;
  }, [query.data]);

  const grouped = useMemo(() => groupNetworkFeed(entries), [entries]);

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
    if (grouped.length >= MIN_VISIBLE_ITEMS) return;
    if (autoLoadsRef.current.count >= MAX_AUTO_LOADS) return;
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

  const syncHref = v?.asGroup
    ? `${groupSettingsHref(viewerDid)}#social-graph`
    : "/settings#social-graph";

  if (!v || (query.isError && grouped.length === 0)) {
    return (
      <Empty
        icon={AlertCircle}
        title="Couldn't load the feed"
        description="The feed service didn't respond. Try again in a moment."
        action={
          v ? (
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
        description="No recent activities, projects, updates or endorsements pass the filters you set."
        action={
          <Button variant="secondary" size="sm" onClick={filters.onReset}>
            Reset filters
          </Button>
        }
      />
    ) : (
      <Empty
        icon={Newspaper}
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
    (item.entry.kind === "cert.create" ||
      item.entry.kind === "collection.create" ||
      item.entry.kind === "project.created_with_cert" ||
      item.entry.kind === "update.create")
      ? [item.entry.uri]
      : [],
  );
  const reactionSubjects = grouped.flatMap((item) =>
    item.type === "entry" &&
    item.entry.kind !== "endorsement.award" &&
    item.entry.kind !== "unknown"
      ? [item.entry.uri]
      : [],
  );
  return (
    // Likes, reposts, and comments for every post that supports them, fetched
    // in batches. Keyed by filter combination so changing filters drops prior batches.
    <LikeScope key={filterKey} subjects={reactionSubjects}>
      <RepostScope key={filterKey} subjects={reactionSubjects}>
        <CommentScope subjects={commentSubjects}>
          <div className="stack">
            <ul className="post-feed">
              {grouped.map((item) => (
                <NetworkFeedPost key={item.key} item={item} />
              ))}
            </ul>
            {query.isFetchNextPageError && (
              <ErrorMessage live>Couldn&apos;t load more items. Try again.</ErrorMessage>
            )}
            <LoadMoreSentinel
              onLoadMore={() => void query.fetchNextPage()}
              loading={query.isFetchingNextPage}
              hasMore={query.hasNextPage}
              label="Load more"
            />
          </div>
        </CommentScope>
      </RepostScope>
    </LikeScope>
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

  const toggleEvaluator = useCallback((did: string) => {
    setExcluded((prev) => toggleInSet(prev, did));
  }, []);

  const toggleKindGroup = useCallback((id: FeedKindGroupId) => {
    setKindGroups((prev) => toggleInSet(prev, id));
  }, []);

  const filters: FeedFilters = {
    excludedParam: [...excluded].sort().join(","),
    kindsParam: resolveKinds(kindGroups).sort().join(","),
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
        description={
          // The personal wording until the viewer is known (a moment); a group's then.
          <Suspense fallback={FEED_DESCRIPTION}>
            <FeedDescription viewer={viewer} />
          </Suspense>
        }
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
