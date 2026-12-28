// What happened in a project or an activity, newest first, on its Overview,
// as the posts an account's feed shows (profile-feed, Post): a project's
// activities as they were published; the updates, attachments, evaluations, measurements and badges
// added to the record or to one of a project's activities; and the gifts it
// received, a day's in one post. The latest few
// show; the rest fold away.

import { connection } from "next/server";
import type { ReactNode } from "react";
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
import { CommentScope, PostCommentButton, PostCommentThread } from "@/components/social/comments";
import { PostReactions, ReactionScope } from "@/components/social/reaction-button";
import { Empty } from "@/components/ui/empty";
import { IntentLink } from "@/components/ui/intent-link";
import { humanize } from "@/lib/format";
import { badgeHref } from "@/lib/navigation/routes";
import { getHandle } from "@/server/external/identity";
import { mayEditAccount, mayPublishForAccount } from "@/server/groups/memberships";
import { getTimeline, type TimelineItem, type TimelineOn } from "@/server/hypercerts/queries";
import { type ActorCard, didOf, rkeyOf } from "@/server/hypercerts/views";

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
const KIND_NOUN = new Map<string, string>([["audio", "recording"]]);

/** "a report", "an audit", "a recording": what kind of attachment, with its article. */
function aKind(kind: string): string {
  const word = KIND_NOUN.get(kind) ?? humanize(kind).toLowerCase();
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
        icon: <Projects size={14} strokeWidth={2.25} />,
      };
    case "gifts":
      return {
        tone: "terracotta",
        label: "Funding",
        icon: <Funding size={14} strokeWidth={2.25} />,
      };
    case "badge":
      return {
        tone: "indigo",
        label: "Badge",
        icon: <Badge size={14} strokeWidth={2.25} />,
      };
    case "evaluation":
      return {
        tone: "ochre",
        label: "Evaluation",
        icon: <Evaluation size={14} strokeWidth={2.25} />,
      };
    case "measurement":
      return {
        tone: "ochre",
        label: "Measurement",
        icon: <Measurement size={14} strokeWidth={2.25} />,
      };
    case "update":
      return {
        tone: "pine",
        label: "Update",
        icon: <Update size={14} strokeWidth={2.25} />,
      };
    case "attachment":
      return {
        tone: "pine",
        label: humanize(item.attachment.kind),
        icon: <Attachment size={14} strokeWidth={2.25} />,
      };
    case "activity":
      return {
        tone: "pine",
        label: "Activity",
        icon: <Activity size={14} strokeWidth={2.25} />,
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
          dateLabel={item.dateLabel}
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
            dateLabel: item.activity.createdLabel,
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
              <Name actor={item.attachment.author} /> added {aKind(item.attachment.kind)}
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
              <IntentLink href={badgeHref(item.badge)} className="post-name" dir="auto">
                {item.badge.title}
              </IntentLink>
            </>
          }
          dateLabel={item.badge.awardedLabel}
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
  const items = noun === "project" ? rawItems.filter((item) => item.kind !== "activity") : rawItems;
  owner = { ...owner, handle: ownerHandle };

  const updateAuthorDids = [
    ...new Set(items.flatMap((item) => (item.kind === "update" ? [didOf(item.update.uri)] : []))),
  ];
  const editableFlags = await Promise.all(
    updateAuthorDids.map(async (did) => [did, await mayEditAccount(did)] as const),
  );
  const editableDids = new Set(editableFlags.flatMap(([did, ok]) => (ok ? [did] : [])));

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
    <ReactionScope subjects={likeSubjects}>
      <CommentScope subjects={commentSubjects}>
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
    </ReactionScope>
  );
}
