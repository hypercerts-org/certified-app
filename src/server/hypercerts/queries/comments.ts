// Comment counts and threaded comment reads against the Hypercerts API.
import "server-only";

import { org } from "@hypercerts-org/api";
import { cacheLife, cacheTag } from "next/cache";
import { COMMENT_CONTENT_TYPE, type CommentItem } from "@/lib/records/comments";
import { logError } from "@/server/telemetry/log";
import { tags } from "../cache";
import { formatDate, type Page, plainText, rkeyOf, toActorCard } from "../views";
import { type AtUri, api, chunks, requestOptions, uniqueSubjects, withHandlesIn } from "./client";

const COMMENTS_PAGE_SIZE = 20;

async function fetchCommentCounts(unique: string[]): Promise<Record<string, number>> {
  "use cache";
  cacheLife("public");
  for (const uri of unique) cacheTag(tags.context(uri));

  const counts: Record<string, number> = {};
  await Promise.all(
    chunks(unique).map(async (batch) => {
      const res = await api.call(
        org.hypercerts.context.getCommentCounts,
        { subjects: batch as AtUri[] },
        requestOptions(),
      );
      for (const item of res.counts) {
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
  const unique = uniqueSubjects(subjects);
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
    requestOptions(),
  );

  const rows: CommentItem[] = attachments.flatMap((view) => {
    const rec = view.record as Record<string, unknown>;
    const text =
      plainText(rec.description)?.trim() ||
      (typeof rec.shortDescription === "string" ? rec.shortDescription.trim() : "") ||
      (typeof rec.title === "string" ? rec.title.trim() : "");
    if (!text) return [];
    const createdAt = typeof rec.createdAt === "string" ? rec.createdAt : "";
    return [
      {
        uri: view.uri,
        cid: view.cid,
        rkey: rkeyOf(view.uri),
        text,
        createdAt,
        date: formatDate(createdAt),
        author: toActorCard(view.author),
      },
    ];
  });

  return {
    items: await withHandlesIn(rows, "author"),
    cursor: nextCursor ?? null,
  };
}
