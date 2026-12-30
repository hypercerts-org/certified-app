"use client";

// Public profile posts and the shared post layout. The first page renders
// on the server. Load more continues from its cursor.

import { Avatar, AvatarStack, IdentityLink, Skeleton, Text } from "@hypercerts-org/ui-react";
import { type ReactNode, useCallback } from "react";
import { toAvatarProps, toIdentityProps } from "@/components/accounts/actor";
import { Activity } from "@/components/icons";
import { PostShareButton } from "@/components/profile/profile-actions";
import { getSkeletonKeys } from "@/components/records/cards";
import { UpdateBody } from "@/components/records/record-context";
import { formatActivityMeta, formatProjectMeta } from "@/components/records/records";
import { PostCommentButton, PostCommentThread } from "@/components/social/comments";
import { PostReactions } from "@/components/social/reaction-button";
import { Empty } from "@/components/ui/empty";
import { IntentLink } from "@/components/ui/intent-link";
import { useCursorPages } from "@/hooks/use-cursor-pages";
import { formatCount, getPluralForm } from "@/lib/format";
import {
  getActivityHref,
  getActorHref,
  getBadgeHref,
  getProjectHref,
  getReceiptHref,
} from "@/lib/navigation/routes";
import type { EventPage } from "@/lib/query-keys";
import type { AtUri } from "@/lib/records/identifiers";
import { isAtUri } from "@/lib/records/validate";
import type { ActorCard, FeedLink, FeedRow, FeedTarget } from "@/server/hypercerts/views";
import { EventList } from "./event-list";

export function Name({ actor }: { actor: ActorCard }) {
  return (
    <IdentityLink
      {...toIdentityProps(actor)}
      href={getActorHref(actor)}
      avatar={false}
      className="post-name"
    />
  );
}

export function PageLink({ link }: { link: FeedLink }) {
  return (
    <IntentLink href={link.href} className="post-name" dir="auto">
      {link.title}
    </IntentLink>
  );
}

/** "A, B and 3 others": the first few named, the rest counted. */
export function Names({
  items,
  count,
  others = "others",
}: {
  items: ReactNode[];
  count: number;
  others?: string;
}) {
  const rest = count - items.length;
  if (items.length === 0) return formatCount(count, others.replace(/s$/, ""), others);
  return (
    <>
      {items.map((item, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a fixed, ordered few
        <span key={i}>
          {i > 0 && (i === items.length - 1 && rest <= 0 ? " and " : ", ")}
          {item}
        </span>
      ))}
      {rest > 0 &&
        ` and ${formatCount(rest)} ${getPluralForm(rest, others.replace(/s$/, ""), others)}`}
    </>
  );
}

function Face({ actor, size = "md" }: { actor: ActorCard; size?: "sm" | "md" }) {
  return <Avatar {...toAvatarProps(actor)} size={size} />;
}

/** A record the post is about: its title, a line under it and its summary. */
export function RecordText({
  href,
  title,
  meta,
  text,
}: {
  href: string;
  title: string;
  meta: string | null;
  text: string | null;
}) {
  return (
    <div className="post-record">
      <IntentLink href={href} className="post-title" dir="auto">
        {title}
      </IntentLink>
      {meta && (
        <Text as="span" size="body-sm" tone="muted">
          {meta}
        </Text>
      )}
      {text && (
        <Text className="clamp" dir="auto">
          {text}
        </Text>
      )}
    </div>
  );
}

/** A record's picture, the post's full width. */
export function Media({ href, src }: { href: string; src: string | null }) {
  if (!src) return null;
  return (
    <IntentLink href={href} className="post-media" tabIndex={-1} aria-hidden>
      {/* biome-ignore lint/performance/noImgElement: indexed images come from many hosts */}
      <img
        src={src}
        alt=""
        loading="lazy"
        // A picture that fails to load leaves no empty frame behind.
        onError={(event) => {
          const frame = event.currentTarget.parentElement;
          if (frame) frame.hidden = true;
        }}
      />
    </IntentLink>
  );
}

function Note({ note }: { note: string | null }) {
  if (!note) return null;
  return (
    <blockquote className="post-note" dir="auto">
      {note}
    </blockquote>
  );
}

/** "· Organization Endorsement", when it says more than "Endorsement". */
function Kind({ badge }: { badge: string | null }) {
  if (!badge || badge === "Endorsement") return null;
  return <span className="post-muted"> · {badge}</span>;
}

/** Where a gift post's amount leads: the account's Funding tab for that direction. */
const FUNDING_TAB: Record<"received" | "given" | "recorded", string> = {
  received: "",
  given: "/given",
  recorded: "",
};

const getTargetKey = (target: FeedTarget) =>
  target.kind === "account"
    ? target.actor.did
    : target.kind === "wallet"
      ? target.address
      : target.uri;

/** Link an award or gift target by name. */
function TargetName({ target }: { target: FeedTarget }) {
  if (target.kind === "account") return <Name actor={target.actor} />;
  if (target.kind === "wallet") {
    return target.href ? (
      <a
        href={target.href}
        className="post-name post-wallet"
        target="_blank"
        rel="noopener noreferrer"
      >
        {target.label}
      </a>
    ) : (
      <span className="post-wallet">{target.label}</span>
    );
  }
  return <PageLink link={target} />;
}

function renderTargetNames(targets: FeedTarget[]) {
  return targets.map((target) => <TargetName key={getTargetKey(target)} target={target} />);
}

/**
 * The accounts' faces and the records' pictures, as a stack; `total`: how
 * many in all. Pictures only: the sentence above names and links them.
 */
function TargetFaces({ targets, total }: { targets: FeedTarget[]; total: number }) {
  return (
    <AvatarStack
      ring="panel"
      total={total}
      avatars={targets.flatMap((target) =>
        target.kind === "account"
          ? [toAvatarProps(target.actor)]
          : target.kind === "record"
            ? [{ name: target.title, src: target.imageUrl, shape: "square" as const }]
            : [],
      )}
    />
  );
}

const GIFTS: Record<"received" | "given" | "recorded", string> = {
  received: "received",
  given: "gave",
  recorded: "recorded",
};

type Parts = {
  who: ActorCard;
  line: ReactNode;
  headAction?: ReactNode;
  body?: ReactNode;
  media?: ReactNode;
  actions?: ReactNode;
  footer?: ReactNode;
};

/**
 * What a post is about when that isn't the owner's account: a project, on
 * its timeline. Its posts name it ("This project received 3 gifts") and lead
 * to its own tabs.
 */
export type FeedSubject = { label: string; href: string };

/** Who acted, what they did, and what it was about. */
function getRowParts(row: FeedRow, owner: ActorCard, subject?: FeedSubject): Parts {
  const me = subject ? subject.label : <Name actor={owner} />;
  switch (row.kind) {
    case "update":
      return {
        who: owner,
        line: (
          <>
            {me} posted an update
            {row.on && (
              <>
                {" "}
                on <PageLink link={row.on} />
              </>
            )}
          </>
        ),
        body: <UpdateBody update={row.update} />,
        actions: (
          <>
            <PostCommentButton subject={row.update.uri} />
            <PostReactions subject={row.update.uri} />
            {row.on && (
              <PostShareButton path={row.on.href} title={row.update.title} what="Update link" />
            )}
          </>
        ),
        footer: <PostCommentThread subject={row.update.uri} />,
      };
    case "activity": {
      const href = getActivityHref(row.activity.uri);
      return {
        who: owner,
        line: <>{me} published an activity</>,
        body: (
          <RecordText
            href={href}
            title={row.activity.title}
            meta={formatActivityMeta(row.activity)}
            text={row.activity.summary}
          />
        ),
        media: <Media href={href} src={row.activity.imageUrl} />,
        actions: (
          <>
            <PostCommentButton subject={row.activity.uri} />
            <PostReactions subject={row.activity.uri} />
            <PostShareButton path={href} title={row.activity.title} what="Activity link" />
          </>
        ),
        footer: <PostCommentThread subject={row.activity.uri} />,
      };
    }
    case "project": {
      const href = getProjectHref(row.project);
      return {
        who: owner,
        line: <>{me} started a project</>,
        body: (
          <RecordText
            href={href}
            title={row.project.title}
            meta={formatProjectMeta(row.project)}
            text={row.project.summary}
          />
        ),
        media: <Media href={href} src={row.project.coverUrl} />,
        actions: (
          <>
            <PostCommentButton subject={row.project.uri} />
            <PostReactions subject={row.project.uri} />
            <PostShareButton path={href} title={row.project.title} what="Project link" />
          </>
        ),
        footer: <PostCommentThread subject={row.project.uri} />,
      };
    }
    case "endorsed":
      return {
        who: owner,
        line: (
          <>
            {me} endorsed{" "}
            {row.subjects.length > 0 ? (
              <Names
                items={row.subjects.map((actor) => <Name key={actor.did} actor={actor} />)}
                count={row.count}
              />
            ) : (
              formatCount(row.count, "account", "accounts")
            )}
            <Kind badge={row.badge} />
          </>
        ),
        body:
          row.count > 1 ? (
            <AvatarStack avatars={row.subjects.map(toAvatarProps)} total={row.count} ring="panel" />
          ) : (
            <Note note={row.note} />
          ),
      };
    case "endorsedBy":
      return {
        who: row.issuer,
        line: (
          <>
            <Name actor={row.issuer} /> endorsed {me}
            <Kind badge={row.badge} />
          </>
        ),
        body: <Note note={row.note} />,
      };
    case "badge":
      return {
        who: row.badge.issuer,
        line: (
          <>
            <Name actor={row.badge.issuer} /> awarded {me} the badge{" "}
            <IntentLink href={getBadgeHref(row.badge)} className="post-name" dir="auto">
              {row.badge.title}
            </IntentLink>
          </>
        ),
      };
    case "awarded":
      return {
        who: owner,
        line: (
          <>
            {me} awarded <PageLink link={row.badge} /> to{" "}
            <Names
              items={renderTargetNames(row.recipients)}
              count={row.count}
              others={row.recipients.length ? "others" : "recipients"}
            />
          </>
        ),
        body:
          row.count > 1 && row.recipients.length > 1 ? (
            <TargetFaces targets={row.recipients} total={row.count} />
          ) : undefined,
      };
    case "followers":
      return {
        who: row.actors[0] ?? owner,
        line: (
          <>
            <Names
              items={row.actors.map((actor) => <Name key={actor.did} actor={actor} />)}
              count={row.count}
            />{" "}
            followed {me}
          </>
        ),
        body:
          row.count > 1 ? (
            <AvatarStack avatars={row.actors.map(toAvatarProps)} total={row.count} ring="panel" />
          ) : undefined,
      };
    case "following":
      return {
        who: owner,
        line: (
          <>
            {me} followed{" "}
            <Names
              items={row.actors.map((actor) => <Name key={actor.did} actor={actor} />)}
              count={row.count}
              others={row.actors.length ? "others" : "accounts"}
            />
          </>
        ),
        body:
          row.count > 1 ? (
            <AvatarStack avatars={row.actors.map(toAvatarProps)} total={row.count} ring="panel" />
          ) : undefined,
      };
    case "projectsFollowed":
      return {
        who: owner,
        line: (
          <>
            {me} followed {getPluralForm(row.count, "the project ", "the projects ")}
            <Names
              items={row.projects.map((project) => <PageLink key={project.href} link={project} />)}
              count={row.count}
            />
          </>
        ),
      };
    case "gifts": {
      const [main, ...others] = row.totals;
      const tab = `${subject?.href ?? getActorHref(owner)}/funding${FUNDING_TAB[row.direction]}`;
      const targets = renderTargetNames(row.targets);
      // Received: from the donors; given and recorded: to what it was for.
      const named =
        targets.length > 0 ? (
          <>
            {row.direction === "received" ? " from " : " to "}
            <Names items={targets} count={row.targetCount} />
          </>
        ) : null;
      const singleReceiptUri = row.count === 1 && isAtUri(row.key) ? row.key : null;
      const receiptPath = singleReceiptUri ? getReceiptHref(singleReceiptUri) : tab;
      return {
        who: owner,
        line: (
          <>
            {me} {GIFTS[row.direction]} {formatCount(row.count, "contribution", "contributions")}
            {named}
          </>
        ),
        body: (
          <>
            {row.targets.filter((target) => target.kind !== "wallet").length > 1 && (
              <TargetFaces targets={row.targets} total={row.targetCount} />
            )}
            {main && (
              <IntentLink href={receiptPath} className="post-amount">
                {main.amount}
                {others.map((total) => (
                  <span key={total.currency} className="post-muted">
                    {" "}
                    + {total.amount}
                  </span>
                ))}
              </IntentLink>
            )}
          </>
        ),
        media:
          row.targets.length === 1 && row.targets[0].kind === "record" ? (
            <Media href={row.targets[0].href} src={row.targets[0].imageUrl} />
          ) : undefined,
        actions: singleReceiptUri ? (
          <>
            <PostCommentButton subject={singleReceiptUri} />
            <PostReactions subject={singleReceiptUri} />
            <PostShareButton
              path={receiptPath}
              title={main ? `${main.amount} funding` : "Funding receipt"}
              what="Receipt link"
            />
          </>
        ) : undefined,
        footer: singleReceiptUri ? <PostCommentThread subject={singleReceiptUri} /> : undefined,
      };
    }
  }
}

export type ProvenanceTone = "pine" | "ochre" | "terracotta" | "indigo";

export type PostProvenance = {
  tone: ProvenanceTone;
  label: string;
  icon?: ReactNode;
};

function getFeedTag(row: FeedRow): { tone: ProvenanceTone; label: string } | undefined {
  switch (row.kind) {
    case "update":
      return { tone: "pine", label: "Update" };
    case "gifts":
      return { tone: "terracotta", label: "Funding" };
    case "project":
      return { tone: "pine", label: "Project" };
    case "activity":
      return { tone: "pine", label: "Activity" };
    case "badge":
    case "awarded":
      return { tone: "indigo", label: "Badge" };
    case "endorsed":
    case "endorsedBy":
      return { tone: "indigo", label: "Endorsement" };
    default:
      return undefined;
  }
}

/**
 * One post: whoever acted (their avatar), a sentence saying what happened,
 * the date under it, then what it was about. The account feed's posts and a
 * project's timeline are all this.
 */
export function Post({
  who,
  line,
  headAction,
  dateLabel: date,
  body,
  media,
  actions,
  footer,
  provenance,
}: Parts & { dateLabel: string | null; provenance?: PostProvenance }) {
  const hasSpineNode = Boolean(provenance?.icon);
  return (
    <li
      className={hasSpineNode ? "post-card provenance-node" : "post-card"}
      data-tone={provenance?.tone}
    >
      {hasSpineNode && provenance?.icon && (
        <span className="provenance-dot" aria-hidden>
          {provenance.icon}
        </span>
      )}
      <div className="post-main">
        {provenance && (
          <div className="provenance-meta">
            <span className="provenance-tag">{provenance.label}</span>
            {date && <span className="post-date">{date}</span>}
          </div>
        )}
        <div className="post-head">
          <IntentLink href={getActorHref(who)} className="post-avatar" tabIndex={-1} aria-hidden>
            <Face actor={who} />
          </IntentLink>
          <div className="post-byline">
            <p className="post-line">{line}</p>
            {!provenance && date && <span className="post-date">{date}</span>}
          </div>
          {headAction && <div className="post-head-action">{headAction}</div>}
        </div>
        {body}
      </div>
      {media}
      {actions && <div className="post-actions">{actions}</div>}
      {footer}
    </li>
  );
}

export function FeedPost({
  row,
  owner,
  subject,
  provenance,
}: {
  row: FeedRow;
  owner: ActorCard;
  subject?: FeedSubject;
  provenance?: PostProvenance;
}) {
  return (
    <Post {...getRowParts(row, owner, subject)} dateLabel={row.dateLabel} provenance={provenance} />
  );
}

function getFeedLikeSubject(row: FeedRow): AtUri | null {
  if (row.kind === "update") return row.update.uri;
  if (row.kind === "activity") return row.activity.uri;
  if (row.kind === "project") return row.project.uri;
  if (row.kind === "gifts" && row.count === 1 && isAtUri(row.key)) return row.key;
  return null;
}

/** The feed, with Load more. */
export function ProfileFeed({ owner, initial }: { owner: ActorCard; initial: EventPage<FeedRow> }) {
  const nextPageUrl = useCallback(
    (cursor: string) =>
      `/api/profile-feed?${new URLSearchParams({ did: owner.did, cursor, viewer: initial.seed?.viewer ?? "" })}`,
    [owner.did, initial.seed?.viewer],
  );
  const { items, ...pages } = useCursorPages(initial, nextPageUrl, (row: FeedRow) => row.key);
  if (items.length === 0) {
    return (
      <Empty
        icon={Activity}
        title="Nothing here yet"
        description="When this account publishes, endorses or follows, it shows here."
      />
    );
  }
  const likeSubjects = items.flatMap((row) => {
    const uri = getFeedLikeSubject(row);
    return uri ? [uri] : [];
  });
  return (
    <EventList likes={likeSubjects} pages={pages}>
      <ul className="post-feed">
        {items.map((row) => (
          <FeedPost key={row.key} row={row} owner={owner} provenance={getFeedTag(row)} />
        ))}
      </ul>
    </EventList>
  );
}

/** Posts on their way: an avatar and a line, then room for a record. */
export function ProfileFeedSkeleton() {
  return (
    <div className="post-feed" aria-hidden>
      {getSkeletonKeys(3).map((slot) => (
        <div key={slot} className="post-card">
          <div className="post-main">
            <div className="post-head">
              <Skeleton variant="box" className="skeleton-person-avatar" />
              <div className="post-byline">
                <Skeleton variant="line" className="skeleton-card-title" />
                <Skeleton variant="line" className="skeleton-card-meta" />
              </div>
            </div>
            <Skeleton variant="text" lines={2} />
          </div>
        </div>
      ))}
    </div>
  );
}
