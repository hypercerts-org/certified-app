"use server";

// Post and delete comments (`org.hypercerts.context.attachment` with
// `contentType: "comment"`) on any record (activity, project, update) as the
// account the user acts as (personal PDS or organization via CGS).

import { l } from "@atproto/lex";
import { org } from "@hypercerts-org/lexicon";
import {
  type AttachmentInput,
  createAttachment,
  deleteAttachment,
} from "@hypercerts-org/sdk/context";
import { updateTag } from "next/cache";
import {
  COMMENT_CONTENT_TYPE,
  type CommentItem,
  getCommentDraftProblem,
  getCommentTitle,
} from "@/lib/records/comments";
import type { AtUri, Did } from "@/lib/records/identifiers";
import { getHandle } from "@/server/external/identity";
import { tags } from "@/server/hypercerts/cache";
import { getActorCards, isAttachmentIndexed } from "@/server/hypercerts/queries";
import {
  type ActorCard,
  formatDate,
  getDidFromUri,
  getRkeyFromUri,
} from "@/server/hypercerts/views";
import {
  atUri,
  createRecordUriSchema,
  did,
  isText,
  parseInput,
} from "@/server/hypercerts/write/action-input";
import { waitAndExpire } from "@/server/hypercerts/write/index-refresh";
import { waitForIndex } from "@/server/hypercerts/write/index-wait";
import { getReadRepository } from "@/server/hypercerts/write/repo-reads";
import { getSdkContext, getWriteFailure, getWriteOptions } from "@/server/hypercerts/write/sdk";
import { authorizeWrite } from "@/server/hypercerts/write/write-access";
import {
  type ActionFailed,
  type ActionFailure,
  buildFailure,
} from "@/server/hypercerts/write/write-messages";
import { trackServerEvent } from "@/server/telemetry/analytics";
import { logError } from "@/server/telemetry/log";

type Action = "post" | "delete";
export type PostCommentResult = { ok: true; comment: CommentItem; indexed: boolean } | ActionFailed;
export type DeleteCommentResult = { ok: true; indexed: boolean } | ActionFailed;

const ATTACHMENT = org.hypercerts.context.attachment.$type;
const commentText = l.custom(
  (value): value is string => isText(value) && !getCommentDraftProblem(value),
  "comment",
);
const POST_INPUT = l.object({ repo: did, subject: atUri, text: commentText });
const DELETE_INPUT = l.object({ commentUri: createRecordUriSchema(ATTACHMENT), subject: atUri });

/** `forbidden`: what a group's refusal says; refused for a personal account, the sign-in is at fault. */
const MESSAGES: Record<Action, Record<ActionFailure, string>> = {
  post: {
    "signed-out": "Your session has ended. Sign in again to post comments.",
    forbidden: "The group refused the comment. Check that you're still a member.",
    invalid: "This comment couldn't be posted as entered.",
    unknown: "We couldn't confirm whether the comment was posted. Reload to check.",
    unavailable: "Couldn't post the comment right now. Please try again.",
  },
  delete: {
    "signed-out": "Your session has ended. Sign in again to delete comments.",
    forbidden: "Only the group's admins and owners can delete a comment another member posted.",
    invalid: "This comment couldn't be deleted.",
    unknown: "We couldn't confirm whether the comment was deleted. Reload to check.",
    unavailable: "Couldn't delete the comment right now. Please try again.",
  },
};

/** Posts a comment on `subject` (AT-URI) as `repo` (DID). */
export async function postComment(input: {
  repo: Did;
  subject: AtUri;
  text: string;
}): Promise<PostCommentResult> {
  const checked = parseInput(POST_INPUT, input);
  if (!checked) return buildFailure("invalid", MESSAGES.post);
  const { repo, subject } = checked;
  const trimmed = checked.text.trim();
  let asOrganization = false;
  try {
    const access = await authorizeWrite(repo, "member");
    asOrganization = access.asOrganization;
    if (!access.ok) return buildFailure(access.reason, MESSAGES.post, asOrganization);
    const { session } = access;

    const createdAt = new Date().toISOString();
    const context = await getSdkContext(session);
    const writeOptions = getWriteOptions(session, repo);
    const newComment: AttachmentInput = {
      title: getCommentTitle(trimmed),
      contentType: COMMENT_CONTENT_TYPE,
      subjects: [{ uri: subject }],
      description: trimmed,
      createdAt,
    };
    const created = await createAttachment(context, newComment, writeOptions);

    const [indexed, cards, handle] = await Promise.all([
      waitForIndex(() => isAttachmentIndexed(created.uri)),
      getActorCards([repo]).catch((err) => {
        logError("[comment] author card lookup failed after post", err, { repo });
        return [] as ActorCard[];
      }),
      getHandle(repo).catch((err) => {
        logError("[comment] author handle lookup failed after post", err, { repo });
        return null;
      }),
    ]);

    updateTag(tags.context(subject));
    updateTag(tags.feed(repo));
    await trackServerEvent("Post comment", {
      props: { scope: asOrganization ? "organization" : "personal" },
    });

    const existingCard = cards.find((card) => card.did === repo);
    const author: ActorCard = existingCard
      ? { ...existingCard, handle: existingCard.handle ?? handle }
      : {
          did: repo,
          handle,
          displayName: handle ? `@${handle}` : repo,
          description: null,
          avatarUrl: null,
          isOrganization: asOrganization,
        };

    return {
      ok: true,
      indexed,
      comment: {
        uri: created.uri,
        cid: created.cid,
        rkey: getRkeyFromUri(created.uri),
        text: trimmed,
        createdAt,
        dateLabel: formatDate(createdAt),
        author,
      },
    };
  } catch (err) {
    return buildFailure(getWriteFailure(err, "comment post"), MESSAGES.post, asOrganization);
  }
}

/** Deletes comment `commentUri` from its repository and expires `subject`'s comment cache. */
export async function deleteComment(input: {
  commentUri: AtUri;
  subject: AtUri;
}): Promise<DeleteCommentResult> {
  const checked = parseInput(DELETE_INPUT, input);
  if (!checked) return buildFailure("invalid", MESSAGES.delete);
  const { commentUri, subject } = checked;
  const repo = getDidFromUri(commentUri);

  let asOrganization = false;
  try {
    const access = await authorizeWrite(repo, "member");
    asOrganization = access.asOrganization;
    if (!access.ok) return buildFailure(access.reason, MESSAGES.delete, asOrganization);
    const { session } = access;

    // Verify the target attachment is actually a comment before deleting at
    // "member" level so non-editors cannot delete project updates via deleteComment.
    const repository = await getReadRepository(session, repo);
    const existing = await repository.getRecord(ATTACHMENT, getRkeyFromUri(commentUri));
    const existingType =
      existing && typeof existing.value.contentType === "string"
        ? existing.value.contentType.trim().toLowerCase()
        : null;
    if (!existing || existingType !== COMMENT_CONTENT_TYPE) {
      return buildFailure("invalid", MESSAGES.delete);
    }

    const context = await getSdkContext(session);
    const writeOptions = getWriteOptions(session, repo);
    await deleteAttachment(context, { attachment: { uri: commentUri } }, writeOptions);

    const indexed = await waitAndExpire(
      async () => !(await isAttachmentIndexed(commentUri)),
      [tags.context(subject), tags.feed(repo)],
    );
    await trackServerEvent("Delete comment", {
      props: { scope: asOrganization ? "organization" : "personal" },
    });
    return { ok: true, indexed };
  } catch (err) {
    return buildFailure(getWriteFailure(err, "comment delete"), MESSAGES.delete, asOrganization);
  }
}
