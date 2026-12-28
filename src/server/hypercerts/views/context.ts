// What others add to an activity or a project (org.hypercerts.context.*):
// evaluations, measurements and attachments. Updates are attachments of type
// "update"; comments (attachments of type "comment") are read on their own
// (queries/comments.ts).

import "server-only";

import { org } from "@hypercerts-org/api";
import { humanize } from "@/lib/format";
import { blobCid, blobImageUrl } from "@/lib/images/blob-image";
import { type RichText, richTextOf } from "@/lib/records/rich-text";
import { safeUrl } from "@/lib/safe-url";
import { timeOf } from "@/server/hypercerts/queries/merged-feed";
import { type ActorCard, toActorCard } from "./actors";
import { formatDate, formatValue } from "./fields";

type EvaluationRecordView = org.hypercerts.context.getEvaluation.EvaluationView;

type MeasurementRecordView = org.hypercerts.context.getMeasurement.MeasurementView;

type AttachmentRecordView = org.hypercerts.context.getAttachment.AttachmentView;

/**
 * A file or page a record points to, with what it reads as. An image has
 * `thumbnail` (shown as a picture, linking to the full size); a sound file
 * has `audio` (played in place).
 */
export type FileLink = { href: string; label: string; thumbnail?: string; audio?: boolean };

/** An evaluation of the work: by its publishing author, its verdict, and its score if it gives one. */
export type Evaluation = {
  uri: string;
  /** The records it evaluates (a project, an activity). */
  subjects: string[];
  /** The account that actually published the evaluation record. */
  author: ActorCard;
  summary: string;
  /** "8", out of "10" (from "1"). */
  score: { value: string; min: string; max: string } | null;
  dateLabel: string | null;
  /** When it was made, for ordering a timeline (0 when unknown). */
  time: number;
  /** Its reports and data, where they are links. */
  files: FileLink[];
};

/** A measured result: "25 hectares", what was measured, when and how. */
export type Measurement = {
  uri: string;
  /** The records it measures (a project, an activity). */
  subjects: string[];
  author: ActorCard;
  /** When it was recorded, for ordering a timeline (0 when unknown). */
  time: number;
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
  uri: string;
  /** The records it is about (a project, an activity). */
  subjects: string[];
  author: ActorCard;
  /** When it was captured or made, for ordering a timeline (0 when unknown). */
  time: number;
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
function fileKind(mimeType: string): string {
  const known = MIME_LABEL.get(mimeType);
  if (known) return known;
  const [type, subtype = ""] = mimeType.split("/");
  if (type === "image") return "Image";
  if (type === "audio") return "Audio";
  if (type === "video") return "Video";
  return subtype.split(/[.+-]/)[0]?.toUpperCase() || "File";
}

/** Web addresses as links; any that isn't http(s) is left out. */
function webLinks(uris: (string | undefined)[]): FileLink[] {
  return uris.flatMap((entry): FileLink[] => {
    const uri = safeUrl(entry);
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
    // A picture on the web loads only over https (no mixed content).
    const picture = /\.(jpe?g|png|webp|gif)$/i.test(file) ? safeUrl(uri, true) : null;
    return [picture ? { href: uri, label, thumbnail: picture } : { href: uri, label }];
  });
}

/**
 * A record's files and links as links: web addresses as they are, blobs at
 * the author's server (`blobBase`: its getBlob address).
 */
function fileLinks(
  content: AttachmentRecordView["record"]["content"],
  did: string,
  blobBase: string | null,
): FileLink[] {
  return (content ?? []).flatMap((item): FileLink[] => {
    if (org.hypercerts.defs.uri.$isTypeOf(item)) return webLinks([item.uri]);
    if (!org.hypercerts.defs.smallBlob.$isTypeOf(item)) return [];
    const cid = blobCid(item.blob);
    if (!cid) return [];
    const { mimeType } = item.blob;
    // Pictures through the image CDN, as every record image.
    if (mimeType.startsWith("image/")) {
      return [
        {
          href: blobImageUrl(did, cid, "full"),
          label: "Image",
          thumbnail: blobImageUrl(did, cid, "card"),
        },
      ];
    }
    if (!blobBase) return [];
    const href = `${blobBase}?${new URLSearchParams({ did, cid })}`;
    return [{ href, label: fileKind(mimeType), audio: mimeType.startsWith("audio/") || undefined }];
  });
}

export function toEvaluation(view: EvaluationRecordView, blobBase: string | null): Evaluation {
  const { record } = view;
  const { score } = record;
  return {
    uri: view.uri,
    author: toActorCard(view.author),
    summary: record.summary.trim(),
    score: score ? { value: score.value, min: score.min, max: score.max } : null,
    dateLabel: formatDate(record.createdAt),
    time: timeOf(record.createdAt),
    subjects: record.subject ? [record.subject.uri] : [],
    files: fileLinks(record.content, view.did, blobBase),
  };
}

export function toMeasurement(view: MeasurementRecordView): Measurement {
  const { record } = view;
  const from = formatDate(record.startDate);
  const to = formatDate(record.endDate);
  return {
    uri: view.uri,
    subjects: (record.subjects ?? []).map((subject) => subject.uri),
    author: toActorCard(view.author),
    time: timeOf(record.createdAt),
    metric: humanize(record.metric),
    value: formatValue(record.value),
    unit: record.unit.trim(),
    periodLabel:
      from && to && from !== to ? `${from} – ${to}` : (from ?? to ?? formatDate(record.createdAt)),
    method: record.methodType ? humanize(record.methodType) : null,
    comment: record.comment?.trim() || null,
    // The Lexicon's methodology and evidence, and a source some apps add of their own.
    files: webLinks([
      "sourceUrl" in record && typeof record.sourceUrl === "string" ? record.sourceUrl : undefined,
      record.methodURI,
      ...(record.evidenceURI ?? []),
    ]),
  };
}

export function toAttachment(view: AttachmentRecordView, blobBase: string | null): Attachment {
  const { record } = view;
  const short = record.shortDescription?.trim();
  return {
    uri: view.uri,
    subjects: (record.subjects ?? []).map((subject) => subject.uri),
    author: toActorCard(view.author),
    time: timeOf(record.capturedAt ?? record.createdAt),
    kind: record.contentType?.trim().toLowerCase() || "attachment",
    title: record.title.trim() || "Untitled",
    dateLabel: formatDate(record.capturedAt ?? record.createdAt),
    body: richTextOf(record.description, view.did) ?? (short ? richTextOf(short) : null),
    files: fileLinks(record.content, view.did, blobBase),
  };
}
