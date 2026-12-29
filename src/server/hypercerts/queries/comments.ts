// Comment counts and threaded comment reads against the Hypercerts API.
import "server-only";

import { org } from "@hypercerts-org/api";
import { cacheLife, cacheTag } from "next/cache";
import { COMMENT_CONTENT_TYPE, type CommentItem } from "@/lib/records/comments";
import { logError } from "@/server/telemetry/log";
import { tags } from "../cache";
import { formatDate, getPlainText, getRkeyFromUri, type Page, toActorCard } from "../views";
import {
  type AtUri,
  api,
  getRequestOptions,
  getUniqueSubjects,
  splitIntoChunks,
  withHandlesIn,
} from "./client";

const COMMENTS_PAGE_SIZE = 20;

async function fetchCommentCounts(unique: string[]): Promise<Record<string, number>> {
  "use cache";
  cacheLife("public");
  for (const uri of unique) cacheTag(tags.context(uri));

  const counts: Record<string, number> = {};
  await Promise.all(
    splitIntoChunks(unique).map(async (batch) => {
      const body = await api.call(
        org.hypercerts.context.getCommentCounts,
        { subjects: batch as AtUri[] },
        getRequestOptions(),
      );
      for (const item of body.counts) {
        counts[item.subject] = item.commentCount;
      }
    }),
  );
  return counts;
}

/**
 * Cached comment counts for up to many record AT-URIs, batched via
 * `org.hypercerts.context.getCommentCounts`. Errors throw out of `"use cache"`
 * (so outages are never cached) and degrade to empty counts here.
 */
export async function getCommentCounts(subjects: string[]): Promise<Record<string, number>> {
  const unique = getUniqueSubjects(subjects);
  if (unique.length === 0) return {};
  try {
    return await fetchCommentCounts(unique);
  } catch (err) {
    logError("[comments] getCommentCounts failed", err, { count: unique.length });
    return {};
  }
}

/**
 * Comments (`org.hypercerts.context.attachment` with `contentType: "comment"`)
 * for `subject`, newest first.
 */
export async function getComments(
  subject: string,
  cursor?: string,
  limit = COMMENTS_PAGE_SIZE,
): Promise<Page<CommentItem>> {
  "use cache";
  cacheLife("public");
  cacheTag(tags.context(subject));

  const { attachments, cursor: nextCursor } = await api.call(
    org.hypercerts.context.listAttachments,
    {
      subjects: [subject as AtUri],
      contentTypes: [COMMENT_CONTENT_TYPE],
      sortDirection: "desc",
      limit,
      cursor,
    },
    getRequestOptions(),
  );

  const rows: CommentItem[] = attachments.flatMap((view) => {
    const rec = view.record;
    const text =
      getPlainText(rec.description)?.trim() || rec.shortDescription?.trim() || rec.title.trim();
    if (!text) return [];
    const { createdAt } = rec;
    return [
      {
        uri: view.uri,
        cid: view.cid,
        rkey: getRkeyFromUri(view.uri),
        text,
        createdAt,
        dateLabel: formatDate(createdAt),
        author: toActorCard(view.author),
      },
    ];
  });

  return {
    items: await withHandlesIn(rows, "author"),
    cursor: nextCursor ?? null,
  };
}
