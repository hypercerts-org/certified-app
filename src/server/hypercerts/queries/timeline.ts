// Timeline posts and the index checks used after writing an update.
import "server-only";
import { org } from "@hypercerts-org/api";
import type { AtUri } from "@/lib/records/identifiers";
import type {
  ActivityCard,
  Attachment,
  BadgeCard,
  Evaluation,
  FeedLink,
  FeedRow,
  Measurement,
} from "../views";
import { fetchOrNull } from "./client";

/** The activity a timeline item is about, when it isn't the project itself. */
export type TimelineOn = FeedLink | null;

export type TimelineItem = { key: string } & (
  | { kind: "projectCreated"; title: string; dateLabel: string | null }
  | { kind: "activity"; activity: ActivityCard }
  | { kind: "update"; update: Attachment; on: TimelineOn; editable?: boolean }
  | { kind: "attachment"; attachment: Attachment; on: TimelineOn }
  | { kind: "evaluation"; evaluation: Evaluation; on: TimelineOn }
  | { kind: "measurement"; measurement: Measurement; on: TimelineOn }
  | { kind: "badge"; badge: BadgeCard; on: TimelineOn }
  | { kind: "gifts"; row: Extract<FeedRow, { kind: "gifts" }>; on: TimelineOn }
);

/** Uncached: whether attachment `uri` is indexed by the Hypercerts API. */
export async function isAttachmentIndexed(uri: AtUri): Promise<boolean> {
  const body = await fetchOrNull(org.hypercerts.context.getAttachment, {
    params: { uri: uri },
  });
  return body !== null;
}

/** Uncached: the indexed CID of attachment `uri`, or null when not yet indexed. */
export async function getIndexedAttachmentCid(uri: AtUri): Promise<string | null> {
  const body = await fetchOrNull(org.hypercerts.context.getAttachment, {
    params: { uri: uri },
  });
  return body?.attachment.cid ?? null;
}
