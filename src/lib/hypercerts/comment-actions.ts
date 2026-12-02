"use server";

// Post and delete comments (`org.hypercerts.context.attachment` with
// `contentType: "comment"`) on any record (activity, project, update) as the
// account the user acts as (personal PDS or organization via CGS).

import type { l } from "@atproto/lex";
import { createAttachment } from "@hypercerts-org/sdk/context";
import { updateTag } from "next/cache";
import { getOAuthSession } from "@/lib/auth/dal";
import { isMember } from "@/lib/cgs";
import {
  COMMENT_CONTENT_TYPE,
  type CommentItem,
  commentDraftProblem,
  commentTitle,
  MAX_COMMENT_LENGTH,
} from "@/lib/comments";
import { tags } from "@/lib/hypercerts/cache";
import { waitForIndex } from "@/lib/hypercerts/index-wait";
import { attachmentIndexed, getActorCards } from "@/lib/hypercerts/queries";
import { sdkContext, type WriteFailure, writeFailure, writeTo } from "@/lib/hypercerts/sdk";
import { type ActorCard, collectionOf, didOf, formatDate, rkeyOf } from "@/lib/hypercerts/views";
import { deleteAttachmentRecord, repositoryFor } from "@/lib/hypercerts/writes";
import { getHandle } from "@/lib/identity";
import { logError } from "@/lib/log";
import { isAtUri, isDid, isRkey } from "@/lib/validate";

type CommentFailure = WriteFailure | "signed-out";
export type CommentActionFailed = { ok: false; reason: CommentFailure; message: string };
export type PostCommentResult =
  | { ok: true; comment: CommentItem; indexed: boolean }
  | CommentActionFailed;
export type DeleteCommentResult = { ok: true; indexed: boolean } | CommentActionFailed;

function messageFor(reason: CommentFailure, action: "post" | "delete", asOrg: boolean): string {
  switch (reason) {
    case "signed-out":
      return `Your session has ended. Sign in again to ${action} comments.`;
    case "forbidden":
      if (!asOrg) return "Your sign-in doesn't allow this. Sign out and sign in again.";
      return action === "post"
        ? "The group refused the comment. Check that you're still a member."
        : "Only the group's admins and owners can delete a comment another member posted.";
    case "invalid":
      return action === "post"
        ? "This comment couldn't be posted as entered."
        : "This comment couldn't be deleted.";
    case "unknown":
      return action === "post"
        ? "We couldn't confirm whether the comment was posted. Reload to check."
        : "We couldn't confirm whether the comment was deleted. Reload to check.";
    case "unavailable":
      return action === "post"
        ? "Couldn't post the comment right now. Please try again."
        : "Couldn't delete the comment right now. Please try again.";
  }
}

function fail(
  reason: CommentFailure,
  action: "post" | "delete",
  asOrg = false,
  override?: string,
): CommentActionFailed {
  return { ok: false, reason, message: override ?? messageFor(reason, action, asOrg) };
}

/** Posts a comment on `subject` (AT-URI) as `repo` (DID). */
export async function postComment(input: {
  repo: string;
  subject: string;
  text: string;
}): Promise<PostCommentResult> {
  if (
    typeof input?.repo !== "string" ||
    !isDid(input.repo) ||
    typeof input?.subject !== "string" ||
    !isAtUri(input.subject) ||
    typeof input?.text !== "string"
  ) {
    return fail("invalid", "post");
  }

  const problem = commentDraftProblem(input.text);
  if (problem === "empty") return fail("invalid", "post", false, "Write a comment first.");
  if (problem === "too-long") {
    return fail(
      "invalid",
      "post",
      false,
      `Comments can be at most ${MAX_COMMENT_LENGTH} characters.`,
    );
  }

  const { repo, subject } = input;
  const trimmed = input.text.trim();
  let asOrg = false;
  try {
    const session = await getOAuthSession();
    if (!session) return fail("signed-out", "post");
    asOrg = repo !== session.did;
    if (!(await isMember(session, repo))) return fail("forbidden", "post", asOrg);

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
        date: formatDate(createdAt),
        author,
      },
    };
  } catch (err) {
    return fail(writeFailure(err, "comment post"), "post", asOrg);
  }
}

/** Deletes comment `commentUri` from its repository and expires `subject`'s comment cache. */
export async function deleteComment(input: {
  commentUri: string;
  subject: string;
}): Promise<DeleteCommentResult> {
  if (
    typeof input?.commentUri !== "string" ||
    !isAtUri(input.commentUri) ||
    typeof input?.subject !== "string" ||
    !isAtUri(input.subject) ||
    collectionOf(input.commentUri) !== "org.hypercerts.context.attachment"
  ) {
    return fail("invalid", "delete");
  }

  const repo = didOf(input.commentUri);
  const rkey = rkeyOf(input.commentUri);
  if (!isDid(repo) || !isRkey(rkey)) return fail("invalid", "delete");

  let asOrg = false;
  try {
    const session = await getOAuthSession();
    if (!session) return fail("signed-out", "delete");
    asOrg = repo !== session.did;
    if (!(await isMember(session, repo))) return fail("forbidden", "delete", asOrg);

    const repository = await repositoryFor(session, repo as l.DidString);
    await deleteAttachmentRecord(repository, rkey);

    const indexed = await waitForIndex(async () => !(await attachmentIndexed(input.commentUri)));
    updateTag(tags.context(input.subject));
    updateTag(tags.feed(repo));
    return { ok: true, indexed };
  } catch (err) {
    return fail(writeFailure(err, "comment delete"), "delete", asOrg);
  }
}
