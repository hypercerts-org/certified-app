"use server";

// Post and delete comments (`org.hypercerts.context.attachment` with
// `contentType: "comment"`) on any record (activity, project, update) as the
// account the user acts as (personal PDS or organization via CGS).

import { l } from "@atproto/lex";
import { createAttachment, deleteAttachment } from "@hypercerts-org/sdk/context";
import { updateTag } from "next/cache";
import {
  COMMENT_CONTENT_TYPE,
  type CommentItem,
  commentDraftProblem,
  commentTitle,
  MAX_COMMENT_LENGTH,
} from "@/lib/records/comments";
import { isDid, isRkey } from "@/lib/records/validate";
import { getHandle } from "@/server/external/identity";
import { tags } from "@/server/hypercerts/cache";
import { attachmentIndexed, getActorCards } from "@/server/hypercerts/queries";
import { type ActorCard, collectionOf, didOf, formatDate, rkeyOf } from "@/server/hypercerts/views";
import { atUri, did, parseInput, text } from "@/server/hypercerts/write/action-input";
import { waitAndExpire } from "@/server/hypercerts/write/index-refresh";
import { waitForIndex } from "@/server/hypercerts/write/index-wait";
import { readRepositoryFor } from "@/server/hypercerts/write/repo-reads";
import { sdkContext, writeFailure, writeTo } from "@/server/hypercerts/write/sdk";
import { authorizeWrite } from "@/server/hypercerts/write/write-access";
import {
  type ActionFailed,
  type ActionFailure,
  failed,
  invalidInput,
} from "@/server/hypercerts/write/write-messages";
import { trackServerEvent } from "@/server/telemetry/analytics";
import { logError } from "@/server/telemetry/log";
import { withinRateLimit } from "@/server/valkey";

type Action = "post" | "delete";
const COMMENT_RATE_LIMIT = 30;
export type PostCommentResult = { ok: true; comment: CommentItem; indexed: boolean } | ActionFailed;
export type DeleteCommentResult = { ok: true; indexed: boolean } | ActionFailed;

const POST_INPUT = l.object({ repo: did, subject: atUri, text });
const DELETE_INPUT = l.object({ commentUri: atUri, subject: atUri });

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
  repo: string;
  subject: string;
  text: string;
}): Promise<PostCommentResult> {
  const checked = parseInput(POST_INPUT, input);
  if (!checked) return failed("invalid", MESSAGES.post);

  const problem = commentDraftProblem(checked.text);
  if (problem === "empty") return invalidInput("Write a comment first.");
  if (problem === "too-long") {
    return invalidInput(`Comments can be at most ${MAX_COMMENT_LENGTH} characters.`);
  }

  const { repo, subject } = checked;
  const trimmed = checked.text.trim();
  let asOrg = false;
  try {
    const access = await authorizeWrite(repo, "member");
    asOrg = access.asOrg;
    if (!access.ok) return failed(access.reason, MESSAGES.post, asOrg);
    const { session } = access;
    if (!(await withinRateLimit(`write:comment:${session.did}`, COMMENT_RATE_LIMIT))) {
      return failed("unavailable", MESSAGES.post, asOrg);
    }

    const createdAt = new Date().toISOString();
    const created = await createAttachment(
      await sdkContext(session),
      {
        title: commentTitle(trimmed),
        contentType: COMMENT_CONTENT_TYPE,
        subjects: [{ uri: subject }],
        description: trimmed,
        createdAt,
      },
      writeTo(session, repo),
    );

    const [indexed, cards, handle] = await Promise.all([
      waitForIndex(() => attachmentIndexed(created.uri)),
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
      props: { scope: asOrg ? "organization" : "personal" },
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
          isOrganization: asOrg,
        };

    return {
      ok: true,
      indexed,
      comment: {
        uri: created.uri,
        cid: created.cid,
        rkey: rkeyOf(created.uri),
        text: trimmed,
        createdAt,
        dateLabel: formatDate(createdAt),
        author,
      },
    };
  } catch (err) {
    return failed(writeFailure(err, "comment post"), MESSAGES.post, asOrg);
  }
}

/** Deletes comment `commentUri` from its repository and expires `subject`'s comment cache. */
export async function deleteComment(input: {
  commentUri: string;
  subject: string;
}): Promise<DeleteCommentResult> {
  const checked = parseInput(DELETE_INPUT, input);
  if (!checked || collectionOf(checked.commentUri) !== "org.hypercerts.context.attachment") {
    return failed("invalid", MESSAGES.delete);
  }
  const { commentUri, subject } = checked;

  const repo = didOf(commentUri);
  const rkey = rkeyOf(commentUri);
  if (!isDid(repo) || !isRkey(rkey)) return failed("invalid", MESSAGES.delete);

  let asOrg = false;
  try {
    const access = await authorizeWrite(repo, "member");
    asOrg = access.asOrg;
    if (!access.ok) return failed(access.reason, MESSAGES.delete, asOrg);
    const { session } = access;
    if (!(await withinRateLimit(`write:comment:${session.did}`, COMMENT_RATE_LIMIT))) {
      return failed("unavailable", MESSAGES.delete, asOrg);
    }

    // Verify the target attachment is actually a comment before deleting at
    // "member" level so non-editors cannot delete project updates via deleteComment.
    const repository = await readRepositoryFor(session, repo);
    const existing = await repository.getRecord("org.hypercerts.context.attachment", rkey);
    const existingType =
      existing && typeof existing.value.contentType === "string"
        ? existing.value.contentType.trim().toLowerCase()
        : null;
    if (!existing || existingType !== COMMENT_CONTENT_TYPE) {
      return failed("invalid", MESSAGES.delete);
    }

    await deleteAttachment(
      await sdkContext(session),
      { attachment: { uri: commentUri } },
      writeTo(session, repo),
    );

    const indexed = await waitAndExpire(
      async () => !(await attachmentIndexed(commentUri)),
      [tags.context(subject), tags.feed(repo)],
    );
    await trackServerEvent("Delete comment", {
      props: { scope: asOrg ? "organization" : "personal" },
    });
    return { ok: true, indexed };
  } catch (err) {
    return failed(writeFailure(err, "comment delete"), MESSAGES.delete, asOrg);
  }
}
