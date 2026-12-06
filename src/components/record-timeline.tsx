// What happened in a project or an activity, newest first, on its Overview,
// as the posts an account's feed shows (profile-feed, Post): a project's
// activities as they were published; the updates, attachments, evaluations, measurements and badges
// added to the record or to one of a project's activities; and the gifts it
// received, a day's in one post. The latest few
// show; the rest fold away.

import {
  Award,
  BarChart3,
  CalendarClock,
  DollarSign,
  FileText,
  FolderKanban,
  Paperclip,
  PenLine,
  ShieldCheck,
} from "lucide-react";
import { connection } from "next/server";
import type { ReactNode } from "react";
import { CommentScope, PostCommentButton, PostCommentThread } from "@/components/comments";
import { Empty } from "@/components/empty";
import { IntentLink } from "@/components/intent-link";
import { LikeScope, PostLikeButton } from "@/components/like-button";
import { PendingSync } from "@/components/pending-sync";
import { PostShareButton } from "@/components/profile-actions";
import { FeedPost, Name, PageLink, Post, type PostProvenance } from "@/components/profile-feed";
import {
  AttachmentBody,
  EvaluationBody,
  EvaluatorNames,
  MeasurementBody,
  UpdateBody,
} from "@/components/record-context";
import { PostRepostButton, RepostScope } from "@/components/repost-button";
import { PostUpdateButton, UpdateOwnerMenu } from "@/components/update-post-controls";
import { humanize } from "@/lib/format";
import { mergePendingTimelineUpdates } from "@/lib/hypercerts/pending-writes";
import { getTimeline, type TimelineItem, type TimelineOn } from "@/lib/hypercerts/queries";
import { type ActorCard, didOf, rkeyOf } from "@/lib/hypercerts/views";
import { getHandle } from "@/lib/identity";
import { mayEditAccount, mayPublishForAccount } from "@/lib/memberships";
import { badgeHref } from "@/lib/routes";

/** Posts shown before the rest fold away. */
const SHOWN = 10;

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
const KIND_NOUN: Record<string, string> = { audio: "recording" };

/** "a report", "an audit", "a recording": what kind of attachment, with its article. */
function aKind(kind: string): string {
  const word = KIND_NOUN[kind] ?? humanize(kind).toLowerCase();
  return `${/^[aeiou]/.test(word) ? "an" : "a"} ${word}`;
}

/** Which record the timeline is a project's or an activity's: how its posts name it. */
export type TimelineNoun = "project" | "activity";

function provenanceFor(item: TimelineItem): PostProvenance {
  switch (item.kind) {
    case "projectCreated":
      return {
        tone: "pine",
        label: "Project",
        icon: <FolderKanban size={14} strokeWidth={2.25} />,
      };
    case "gifts":
      return {
        tone: "terracotta",
        label: "Funding",
        icon: <DollarSign size={14} strokeWidth={2.25} />,
      };
    case "badge":
      return {
        tone: "indigo",
        label: "Badge",
        icon: <Award size={14} strokeWidth={2.25} />,
      };
    case "evaluation":
      return {
        tone: "ochre",
        label: "Evaluation",
        icon: <ShieldCheck size={14} strokeWidth={2.25} />,
      };
    case "measurement":
      return {
        tone: "ochre",
        label: "Measurement",
        icon: <BarChart3 size={14} strokeWidth={2.25} />,
      };
    case "update":
      return {
        tone: "pine",
        label: "Update",
        icon: <PenLine size={14} strokeWidth={2.25} />,
      };
    case "attachment":
      return {
        tone: "pine",
        label: humanize(item.attachment.kind),
        icon: <Paperclip size={14} strokeWidth={2.25} />,
      };
    case "activity":
      return {
        tone: "pine",
        label: "Activity",
        icon: <FileText size={14} strokeWidth={2.25} />,
      };
  }
}

function TimelinePost({
  item,
  owner,
  href,
  noun,
  recordUri,
  editableDids,
}: {
  item: TimelineItem;
  /** The record's author, and the record's page. */
  owner: ActorCard;
  href: string;
  noun: TimelineNoun;
  recordUri: string;
  editableDids: ReadonlySet<string>;
}): ReactNode {
  const provenance = provenanceFor(item);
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
          date={item.date}
        />
      );
    case "gifts":
      return (
        <FeedPost
          row={item.row}
          owner={owner}
          subject={{ label: `This ${noun}`, href }}
          provenance={provenance}
        />
      );
    case "activity":
      return (
        <FeedPost
          row={{
            kind: "activity",
            key: item.key,
            date: item.activity.createdAt,
            activity: item.activity,
          }}
          owner={item.activity.author}
          provenance={provenance}
        />
      );
    case "update": {
      const updateRepo = didOf(item.update.uri);
      const updateRkey = rkeyOf(item.update.uri);
      const canEdit = editableDids.has(updateRepo);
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
          date={item.update.date}
          body={<UpdateBody update={item.update} />}
          actions={
            <>
              <PostCommentButton subject={item.update.uri} />
              <PostRepostButton subject={item.update.uri} />
              <PostLikeButton subject={item.update.uri} />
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
              <Name actor={item.attachment.author} /> added {aKind(item.attachment.kind)}
              <On on={item.on} />
            </>
          }
          date={item.attachment.date}
          body={<AttachmentBody attachment={item.attachment} />}
          actions={
            <>
              <PostRepostButton subject={item.attachment.uri} />
              <PostLikeButton subject={item.attachment.uri} />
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
      const [first] = item.evaluation.evaluators;
      if (!first) return null;
      return (
        <Post
          provenance={provenance}
          who={first}
          line={
            <>
              <EvaluatorNames evaluators={item.evaluation.evaluators} /> evaluated{" "}
              {item.on ? <PageLink link={item.on} /> : `the ${noun}`}
            </>
          }
          date={item.evaluation.date}
          body={<EvaluationBody evaluation={item.evaluation} />}
          actions={
            <>
              <PostRepostButton subject={item.evaluation.uri} />
              <PostLikeButton subject={item.evaluation.uri} />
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
          date={item.measurement.period}
          body={<MeasurementBody measurement={item.measurement} />}
          actions={
            <>
              <PostRepostButton subject={item.measurement.uri} />
              <PostLikeButton subject={item.measurement.uri} />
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
              <IntentLink href={badgeHref(item.badge)} className="post-name" dir="auto">
                {item.badge.title}
              </IntentLink>
            </>
          }
          date={item.badge.awarded}
        />
      );
  }
}

function timelineLikeSubject(item: TimelineItem): string | null {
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
      return item.row.count === 1 && item.row.key.startsWith("at://") ? item.row.key : null;
    default:
      return null;
  }
}

export async function RecordTimeline({
  uri,
  owner,
  href,
  noun,
  emptyless = false,
}: {
  uri: string;
  owner: ActorCard;
  href: string;
  noun: TimelineNoun;
  /** Nothing at all when empty: the page already shows something (an activity's text). */
  emptyless?: boolean;
}) {
  await connection(); // per visit: not in the cached page
  // The owner's handle (for the links to it) alongside the timeline: a card
  // as the API has it comes without one.
  const [rawItems, ownerHandle, canPostUpdate] = await Promise.all([
    getTimeline(uri),
    owner.handle ? owner.handle : getHandle(owner.did),
    mayPublishForAccount(owner.did),
  ]);
  const baseItems =
    noun === "project" ? rawItems.filter((item) => item.kind !== "activity") : rawItems;
  const { items, hasPending: hasPendingUpdates } = canPostUpdate
    ? await mergePendingTimelineUpdates(uri, baseItems)
    : { items: baseItems, hasPending: false };
  owner = { ...owner, handle: ownerHandle };

  const updateAuthorDids = [
    ...new Set(items.flatMap((item) => (item.kind === "update" ? [didOf(item.update.uri)] : []))),
  ];
  const editableFlags = await Promise.all(
    updateAuthorDids.map(async (did) => [did, await mayEditAccount(did)] as const),
  );
  const editableDids = new Set(editableFlags.flatMap(([did, ok]) => (ok ? [did] : [])));

  const sync = (
    <PendingSync active={hasPendingUpdates} repo={owner.did} bucket="updates" listUri={uri} />
  );

  if (items.length === 0) {
    if (emptyless) {
      if (!canPostUpdate) return hasPendingUpdates ? sync : null;
      return (
        <>
          {sync}
          <div className="timeline-toolbar">
            <PostUpdateButton repo={owner.did} subjectUri={uri} />
          </div>
        </>
      );
    }
    return (
      <>
        {sync}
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
      </>
    );
  }
  const likeSubjects = items.flatMap((item) => {
    const subject = timelineLikeSubject(item);
    return subject ? [subject] : [];
  });
  const commentSubjects = items.flatMap((item) =>
    item.kind === "activity"
      ? [item.activity.uri]
      : item.kind === "update"
        ? [item.update.uri]
        : item.kind === "gifts" && item.row.count === 1 && item.row.key.startsWith("at://")
          ? [item.row.key]
          : [],
  );
  const shown = items.slice(0, SHOWN);
  const rest = items.slice(SHOWN);
  return (
    <LikeScope subjects={likeSubjects}>
      <RepostScope subjects={likeSubjects}>
        <CommentScope subjects={commentSubjects}>
          {sync}
          <div className="stack">
            {canPostUpdate && (
              <div className="timeline-toolbar">
                <PostUpdateButton repo={owner.did} subjectUri={uri} />
              </div>
            )}
            <ul className="post-feed provenance-spine">
              {shown.map((item) => (
                <TimelinePost
                  key={item.key}
                  item={item}
                  owner={owner}
                  href={href}
                  noun={noun}
                  recordUri={uri}
                  editableDids={editableDids}
                />
              ))}
            </ul>
            {rest.length > 0 && (
              // A disclosure: opens without JavaScript, and its posts stay in the page for find.
              <details className="updates-more">
                <summary>Show {rest.length} older</summary>
                <ul className="post-feed provenance-spine">
                  {rest.map((item) => (
                    <TimelinePost
                      key={item.key}
                      item={item}
                      owner={owner}
                      href={href}
                      noun={noun}
                      recordUri={uri}
                      editableDids={editableDids}
                    />
                  ))}
                </ul>
              </details>
            )}
          </div>
        </CommentScope>
      </RepostScope>
    </LikeScope>
  );
}
