"use client";

// What happened in a project or an activity, newest first, on its Overview,
// as the posts an account's feed shows (profile-feed, Post): a project's
// activities as they were published; the updates, attachments, evaluations, measurements and badges
// added to the record or to one of a project's activities; and the gifts it
// received, a day's in one post.

import type { ReactNode } from "react";
import { EventList } from "@/components/feed/event-list";
import {
  FeedPost,
  Name,
  PageLink,
  Post,
  type PostProvenance,
} from "@/components/feed/profile-feed";
import {
  Activity,
  Attachment,
  Badge,
  CalendarClock,
  type CertifiedIcon,
  Evaluation,
  Funding,
  Measurement,
  Projects,
  Update,
} from "@/components/icons";
import { PostShareButton } from "@/components/profile/profile-actions";
import {
  AttachmentBody,
  EvaluationBody,
  MeasurementBody,
  UpdateBody,
} from "@/components/records/record-context";
import { PostUpdateButton, UpdateOwnerMenu } from "@/components/records/update-post-controls";
import { PostCommentButton, PostCommentThread } from "@/components/social/comments";
import { PostReactions } from "@/components/social/reaction-button";
import { Empty } from "@/components/ui/empty";
import { IntentLink } from "@/components/ui/intent-link";
import { useCursorPages } from "@/hooks/use-cursor-pages";
import { formatToken } from "@/lib/format";
import { getBadgeHref } from "@/lib/navigation/routes";
import type { EventPage } from "@/lib/query-keys";
import { getDidFromUri, getRkeyFromUri } from "@/lib/records/at-uri";
import type { AtUri } from "@/lib/records/identifiers";
import { isAtUri } from "@/lib/records/validate";
import type { TimelineItem, TimelineOn } from "@/server/hypercerts/queries";
import type { ActorCard } from "@/server/hypercerts/views";

/** " on {activity}", when the post is about one of the project's activities. */
function On({ on }: { on: TimelineOn }) {
  if (!on) return null;
  return (
    <>
      {" on "}
      <PageLink link={on} />
    </>
  );
}

/** Kinds that don't read as a noun after "added a". */
const KIND_NOUN = new Map<string, string>([["audio", "recording"]]);

/** "a report", "an audit", "a recording": what kind of attachment, with its article. */
function formatKindWithArticle(kind: string): string {
  const word = KIND_NOUN.get(kind) ?? formatToken(kind).toLowerCase();
  return `${/^[aeiou]/.test(word) ? "an" : "a"} ${word}`;
}

/** Which record the timeline is a project's or an activity's: how its posts name it. */
export type TimelineNoun = "project" | "activity";

function getPostProvenance(item: TimelineItem): PostProvenance {
  const tag = (tone: PostProvenance["tone"], label: string, Icon: CertifiedIcon) => ({
    tone,
    label,
    icon: <Icon size={14} strokeWidth={2.25} />,
  });
  switch (item.kind) {
    case "projectCreated":
      return tag("pine", "Project", Projects);
    case "gifts":
      return tag("terracotta", "Funding", Funding);
    case "badge":
      return tag("indigo", "Badge", Badge);
    case "evaluation":
      return tag("ochre", "Evaluation", Evaluation);
    case "measurement":
      return tag("ochre", "Measurement", Measurement);
    case "update":
      return tag("pine", "Update", Update);
    case "attachment":
      return tag("pine", formatToken(item.attachment.kind), Attachment);
    case "activity":
      return tag("pine", "Activity", Activity);
  }
}

function TimelinePost({
  item,
  owner,
  href,
  noun,
  recordUri,
}: {
  item: TimelineItem;
  /** The record's author, and the record's page. */
  owner: ActorCard;
  href: string;
  noun: TimelineNoun;
  recordUri: AtUri;
}): ReactNode {
  const provenance = getPostProvenance(item);
  switch (item.kind) {
    case "projectCreated":
      return (
        <Post
          provenance={provenance}
          who={owner}
          line={
            <>
              <Name actor={owner} /> created this project
            </>
          }
          dateLabel={item.dateLabel}
        />
      );
    case "gifts":
      return (
        <FeedPost
          row={item.row}
          owner={owner}
          subject={
            item.on ? { label: item.on.title, href: item.on.href } : { label: `This ${noun}`, href }
          }
          provenance={provenance}
        />
      );
    case "activity":
      return (
        <FeedPost
          row={{
            kind: "activity",
            key: item.key,
            dateLabel: item.activity.createdLabel,
            activity: item.activity,
          }}
          owner={item.activity.author}
          provenance={provenance}
        />
      );
    case "update": {
      const updateRepo = getDidFromUri(item.update.uri);
      const updateRkey = getRkeyFromUri(item.update.uri);
      const canEdit = item.editable;
      const subjectUri = item.update.subjects[0] ?? recordUri;
      return (
        <Post
          provenance={provenance}
          who={item.update.author}
          line={
            <>
              <Name actor={item.update.author} /> posted an update
              <On on={item.on} />
            </>
          }
          headAction={
            canEdit && updateRkey ? (
              <UpdateOwnerMenu
                repo={updateRepo}
                rkey={updateRkey}
                subjectUri={subjectUri}
                title={item.update.title}
              />
            ) : undefined
          }
          dateLabel={item.update.dateLabel}
          body={<UpdateBody update={item.update} />}
          actions={
            <>
              <PostCommentButton subject={item.update.uri} />
              <PostReactions subject={item.update.uri} />
              <PostShareButton
                path={item.on?.href ?? href}
                title={item.update.title || item.on?.title || "Update"}
                what="Update link"
              />
            </>
          }
          footer={<PostCommentThread subject={item.update.uri} />}
        />
      );
    }
    case "attachment":
      return (
        <Post
          provenance={provenance}
          who={item.attachment.author}
          line={
            <>
              <Name actor={item.attachment.author} /> added{" "}
              {formatKindWithArticle(item.attachment.kind)}
              <On on={item.on} />
            </>
          }
          dateLabel={item.attachment.dateLabel}
          body={<AttachmentBody attachment={item.attachment} />}
          actions={
            <>
              <PostReactions subject={item.attachment.uri} />
              <PostShareButton
                path={item.on?.href ?? href}
                title={item.attachment.title || item.on?.title || "Attachment"}
                what="Link"
              />
            </>
          }
        />
      );
    case "evaluation": {
      return (
        <Post
          provenance={provenance}
          who={item.evaluation.author}
          line={
            <>
              <Name actor={item.evaluation.author} /> evaluated{" "}
              {item.on ? <PageLink link={item.on} /> : `the ${noun}`}
            </>
          }
          dateLabel={item.evaluation.dateLabel}
          body={<EvaluationBody evaluation={item.evaluation} />}
          actions={
            <>
              <PostReactions subject={item.evaluation.uri} />
              <PostShareButton
                path={item.on?.href ?? href}
                title={item.on?.title ?? "Evaluation"}
                what="Link"
              />
            </>
          }
        />
      );
    }
    case "measurement":
      return (
        <Post
          provenance={provenance}
          who={item.measurement.author}
          line={
            <>
              <Name actor={item.measurement.author} /> recorded a measurement
              <On on={item.on} />
            </>
          }
          dateLabel={item.measurement.periodLabel}
          body={<MeasurementBody measurement={item.measurement} />}
          actions={
            <>
              <PostReactions subject={item.measurement.uri} />
              <PostShareButton
                path={item.on?.href ?? href}
                title={item.on?.title ?? "Measurement"}
                what="Link"
              />
            </>
          }
        />
      );
    case "badge":
      return (
        <Post
          provenance={provenance}
          who={item.badge.issuer}
          line={
            <>
              <Name actor={item.badge.issuer} /> awarded{" "}
              {item.on ? <PageLink link={item.on} /> : `the ${noun}`} the badge{" "}
              <IntentLink href={getBadgeHref(item.badge)} className="post-name" dir="auto">
                {item.badge.title}
              </IntentLink>
            </>
          }
          dateLabel={item.badge.awardedLabel}
        />
      );
  }
}

function getTimelineLikeSubject(item: TimelineItem): AtUri | null {
  switch (item.kind) {
    case "activity":
      return item.activity.uri;
    case "update":
      return item.update.uri;
    case "attachment":
      return item.attachment.uri;
    case "evaluation":
      return item.evaluation.uri;
    case "measurement":
      return item.measurement.uri;
    case "gifts":
      return item.row.count === 1 && isAtUri(item.row.key) ? item.row.key : null;
    default:
      return null;
  }
}

export function TimelinePosts({
  initial,
  canPostUpdate,
  revision,
  uri,
  owner,
  href,
  noun,
  emptyless = false,
}: {
  initial: EventPage<TimelineItem>;
  canPostUpdate: boolean;
  revision: string;
  uri: AtUri;
  owner: ActorCard;
  href: string;
  noun: TimelineNoun;
  /** Nothing at all when empty: the page already shows something (an activity's text). */
  emptyless?: boolean;
}) {
  const { items, ...pages } = useCursorPages(
    initial,
    (cursor) =>
      `/api/record-timeline?${new URLSearchParams({ uri, cursor, viewer: initial.seed?.viewer ?? "" })}`,
    (item) => item.key,
    revision,
    "visit",
  );

  if (items.length === 0) {
    if (emptyless) {
      if (!canPostUpdate) return null;
      return (
        <div className="timeline-toolbar">
          <PostUpdateButton repo={owner.did} subjectUri={uri} />
        </div>
      );
    }
    return (
      <Empty
        icon={CalendarClock}
        title="Nothing here yet"
        description="Updates, evaluations, badges, and funding receipts show here as they come in."
        action={
          canPostUpdate ? (
            <PostUpdateButton repo={owner.did} subjectUri={uri} variant="primary" />
          ) : undefined
        }
      />
    );
  }
  const likeSubjects = items.flatMap((item) => {
    const subject = getTimelineLikeSubject(item);
    return subject ? [subject] : [];
  });
  const commentSubjects = items.flatMap((item) =>
    item.kind === "activity"
      ? [item.activity.uri]
      : item.kind === "update"
        ? [item.update.uri]
        : item.kind === "gifts" && item.row.count === 1 && isAtUri(item.row.key)
          ? [item.row.key]
          : [],
  );
  return (
    <EventList likes={likeSubjects} comments={commentSubjects} pages={pages}>
      {canPostUpdate && (
        <div className="timeline-toolbar">
          <PostUpdateButton repo={owner.did} subjectUri={uri} />
        </div>
      )}
      <ul className="post-feed provenance-spine">
        {items.map((item) => (
          <TimelinePost
            key={item.key}
            item={item}
            owner={owner}
            href={href}
            noun={noun}
            recordUri={uri}
          />
        ))}
      </ul>
    </EventList>
  );
}
