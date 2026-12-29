// What others add to an activity or a project (org.hypercerts.context.*):
// evaluations, measurements and attachments. Updates are attachments of type
// "update"; comments (attachments of type "comment") are read on their own
// (queries/comments.ts).

import "server-only";

import { org } from "@hypercerts-org/api";
import { formatToken } from "@/lib/format";
import { getBlobCid, getBlobImageUrl } from "@/lib/images/blob-image";
import type { AtUri, Did } from "@/lib/records/identifiers";
import { type RichText, toRichText } from "@/lib/records/rich-text";
import { toSafeUrl } from "@/lib/safe-url";
import { signImageProxyUrl } from "@/server/external/image-proxy";
import { type ActorCard, toActorCard } from "./actors";
import type { EventRecord } from "./events";
import { formatDate, formatValue } from "./fields";

type EvaluationRecordView = org.hypercerts.context.getEvaluation.EvaluationView;

type AttachmentRecordView = org.hypercerts.context.getAttachment.AttachmentView;

/**
 * A file or page a record points to, with what it reads as. An image has
 * `thumbnail` (shown as a picture, linking to the full size); a sound file
 * has `audio` (played in place).
 */
export type FileLink = { href: string; label: string; thumbnail?: string; audio?: boolean };

/** An evaluation of the work: by its publishing author, its verdict, and its score if it gives one. */
export type Evaluation = {
  uri: AtUri;
  /** The records it evaluates (a project, an activity). */
  subjects: AtUri[];
  /** The account that actually published the evaluation record. */
  author: ActorCard;
  summary: string;
  /** "8", out of "10" (from "1"). */
  score: { value: string; min: string; max: string } | null;
  dateLabel: string | null;
  /** Its reports and data, where they are links. */
  files: FileLink[];
};

/** A measured result: "25 hectares", what was measured, when and how. */
export type Measurement = {
  uri: AtUri;
  /** The records it measures (a project, an activity). */
  subjects: AtUri[];
  author: ActorCard;
  /** "Forest area restored". */
  metric: string;
  /** The value as written, numbers grouped: "1,250", "30000 records". */
  value: string;
  unit: string;
  /** When it was measured: a date, or a period. */
  periodLabel: string | null;
  /** "Manual count". */
  method: string | null;
  comment: string | null;
  /** Its source, methodology or evidence, as links. */
  files: FileLink[];
};

/** An attachment: an update, a report, a recording, a photo. */
export type Attachment = {
  uri: AtUri;
  /** The records it is about (a project, an activity). */
  subjects: AtUri[];
  author: ActorCard;
  /** The record's own type ("update", "report", "audio"), as written. */
  kind: string;
  title: string;
  dateLabel: string | null;
  body: RichText | null;
  files: FileLink[];
};

const MIME_LABEL = new Map<string, string>([
  ["application/pdf", "PDF"],
  ["text/csv", "CSV"],
  ["application/json", "JSON"],
  ["application/zip", "ZIP"],
]);

/** "PDF", "Image", "Audio", or the file's subtype in capitals. */
function getFileKind(mimeType: string): string {
  const known = MIME_LABEL.get(mimeType);
  if (known) return known;
  const [type, subtype = ""] = mimeType.split("/");
  if (type === "image") return "Image";
  if (type === "audio") return "Audio";
  if (type === "video") return "Video";
  return subtype.split(/[.+-]/)[0]?.toUpperCase() || "File";
}

/** Web addresses as links; any that isn't http(s) is left out. */
function toWebLinks(uris: (string | undefined)[]): FileLink[] {
  return uris.flatMap((entry): FileLink[] => {
    const uri = toSafeUrl(entry);
    if (!uri) return [];
    const { hostname, pathname } = new URL(uri);
    const rawSegment = pathname.split("/").filter(Boolean).at(-1) ?? "";
    let file = rawSegment;
    try {
      file = decodeURIComponent(rawSegment);
    } catch {
      // Malformed percent-encoding: keep the raw segment for extension matching.
    }
    const label = /\.[a-z0-9]{2,5}$/i.test(file) ? file : hostname.replace(/^www\./, "");
    // Inline thumbnails load through the signed image proxy (or CDN directly);
    // `href` stays the original outbound link.
    const picture = /\.(jpe?g|png|webp|gif)$/i.test(file) ? signImageProxyUrl(uri) : null;
    return [picture ? { href: uri, label, thumbnail: picture } : { href: uri, label }];
  });
}

/**
 * A record's files and links as links: web addresses as they are, blobs at
 * the author's server (`getBlobBase`: its getBlob address).
 */
function toFileLinks(
  content: AttachmentRecordView["record"]["content"],
  did: Did,
  blobBase: string | null,
): FileLink[] {
  return (content ?? []).flatMap((item): FileLink[] => {
    if (org.hypercerts.defs.uri.$isTypeOf(item)) return toWebLinks([item.uri]);
    if (!org.hypercerts.defs.smallBlob.$isTypeOf(item)) return [];
    const cid = getBlobCid(item.blob);
    if (!cid) return [];
    const { mimeType } = item.blob;
    // Pictures through the image CDN, as every record image.
    if (mimeType.startsWith("image/")) {
      return [
        {
          href: getBlobImageUrl(did, cid, "full"),
          label: "Image",
          thumbnail: getBlobImageUrl(did, cid, "card"),
        },
      ];
    }
    if (!blobBase) return [];
    const href = `${blobBase}?${new URLSearchParams({ did, cid })}`;
    return [
      { href, label: getFileKind(mimeType), audio: mimeType.startsWith("audio/") || undefined },
    ];
  });
}

type ProjectedContext = {
  uri: AtUri;
  did: Did;
  actorCard: ActorCard;
  record: Partial<EventRecord>;
};

export function toEvaluation(
  view: EvaluationRecordView | ProjectedContext,
  blobBase: string | null,
): Evaluation {
  const { record } = view;
  const { score } = record;
  return {
    uri: view.uri,
    author: "actorCard" in view ? view.actorCard : toActorCard(view.author),
    summary: record.summary?.trim() ?? "",
    score: score ? { value: score.value, min: score.min, max: score.max } : null,
    dateLabel: formatDate(record.createdAt),
    subjects:
      "actorCard" in view
        ? (view.record.subjects ?? [])
        : view.record.subject
          ? [view.record.subject.uri]
          : [],
    files: toFileLinks(record.content, view.did, blobBase),
  };
}

function toContextFields(view: AttachmentRecordView | ProjectedContext) {
  return {
    uri: view.uri,
    subjects: (view.record.subjects ?? []).map((subject) =>
      typeof subject === "string" ? subject : subject.uri,
    ),
    author: "actorCard" in view ? view.actorCard : toActorCard(view.author),
  };
}

export function toMeasurement(view: ProjectedContext): Measurement {
  const { record } = view;
  const from = formatDate(record.startDate);
  const to = formatDate(record.endDate);
  return {
    ...toContextFields(view),
    metric: formatToken(record.metric ?? ""),
    value: formatValue(record.value ?? ""),
    unit: record.unit?.trim() ?? "",
    periodLabel:
      from && to && from !== to ? `${from} – ${to}` : (from ?? to ?? formatDate(record.createdAt)),
    method: record.methodType ? formatToken(record.methodType) : null,
    comment: record.comment?.trim() || null,
    // The Lexicon's methodology and evidence, and a source some apps add of their own.
    files: toWebLinks([record.sourceUrl, record.methodURI, ...(record.evidenceURI ?? [])]),
  };
}

export function toAttachment(
  view: AttachmentRecordView | ProjectedContext,
  blobBase: string | null,
): Attachment {
  const { record } = view;
  const short = record.shortDescription?.trim();
  return {
    ...toContextFields(view),
    kind: record.contentType?.trim().toLowerCase() || "attachment",
    title: record.title?.trim() || "Untitled",
    dateLabel: formatDate(record.capturedAt ?? record.createdAt),
    body: toRichText(record.description, view.did) ?? (short ? toRichText(short) : null),
    files: toFileLinks(record.content, view.did, blobBase),
  };
}
