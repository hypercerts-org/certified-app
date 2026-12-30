// What others add to a project or an activity, as its timeline's posts show
// it (record-timeline): an evaluation, a measurement, an update or another
// attachment, each with its files.

import { ExpandableText, Heading, Text } from "@hypercerts-org/ui-react";
import {
  Attachment as AttachmentIcon,
  AudioLines,
  ExternalLink,
  Feed,
  FileText,
  type HypercertsIcon,
  Image as ImageIcon,
} from "@hypercerts-org/ui-react/icons";
import { PictureGrid } from "@/components/ui/picture-viewer";
import { RichText } from "@/components/ui/rich-text";
import type { Attachment, Evaluation, FileLink, Measurement } from "@/server/hypercerts/views";

/**
 * A record's files: pictures as a grid of thumbnails (each opens the
 * viewer), sound files as players, the rest as links in a new tab.
 */
function Files({ files }: { files: FileLink[] }) {
  const pictures = files.filter((file) => file.thumbnail);
  const sounds = files.filter((file) => file.audio);
  const links = files.filter((file) => !file.thumbnail && !file.audio);
  return (
    <>
      {pictures.length > 0 && (
        <PictureGrid
          pictures={pictures.map((file) => {
            const thumbnail = file.thumbnail ?? file.href;
            return {
              src: thumbnail.startsWith("/api/image?") ? thumbnail : file.href,
              thumbnail,
              original: file.href,
            };
          })}
        />
      )}
      {sounds.map((file) => (
        // biome-ignore lint/a11y/useMediaCaption: field recordings have no speech to caption
        <audio key={file.href} className="context-audio" controls preload="none" src={file.href} />
      ))}
      {links.length > 0 && (
        <ul className="context-files">
          {links.map((file) => (
            <li key={file.href}>
              <a href={file.href} target="_blank" rel="ugc nofollow noopener noreferrer">
                <ExternalLink size={14} aria-hidden />
                {file.label}
                <span className="visually-hidden"> (opens in a new tab)</span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

// Evaluations ----------------------------------------------------------------

function EvaluationScore({ score }: { score: NonNullable<Evaluation["score"]> }) {
  return (
    <span
      className="evaluation-score"
      title={`Scored ${score.value} on a scale from ${score.min} to ${score.max}`}
    >
      <strong>{score.value}</strong>
      <span>/ {score.max}</span>
    </span>
  );
}

function EvaluationText({ evaluation }: { evaluation: Evaluation }) {
  return (
    <>
      {evaluation.summary && (
        <ExpandableText lines={4} className="expandable-fade">
          <Text relaxed className="prewrap" dir="auto">
            {evaluation.summary}
          </Text>
        </ExpandableText>
      )}
      <Files files={evaluation.files} />
    </>
  );
}

/** An evaluation in a timeline post: its score, then what it says. */
export function EvaluationBody({ evaluation }: { evaluation: Evaluation }) {
  return (
    <div className="evaluation">
      {evaluation.score && <EvaluationScore score={evaluation.score} />}
      <EvaluationText evaluation={evaluation} />
    </div>
  );
}

// Measurements ---------------------------------------------------------------

/** The value with its unit, unless the value already says it ("30,000 records"). */
function formatWithUnit({ value, unit }: Measurement): string {
  if (!unit || value.toLowerCase().includes(unit.toLowerCase())) return value;
  return unit === "%" ? `${value}%` : `${value} ${unit}`;
}

/**
 * A measurement in a timeline post: the value, what it is, how, and its
 * sources (the post's date is when it was measured).
 */
export function MeasurementBody({ measurement }: { measurement: Measurement }) {
  return (
    <div className="measurement">
      <span className="measurement-value">{formatWithUnit(measurement)}</span>
      <span className="measurement-metric" dir="auto">
        {measurement.metric}
      </span>
      {measurement.method && <span className="measurement-meta">{measurement.method}</span>}
      {measurement.comment && (
        <span className="measurement-comment" dir="auto">
          {measurement.comment}
        </span>
      )}
      <Files files={measurement.files} />
    </div>
  );
}

// Updates --------------------------------------------------------------------

/** An update in a timeline post: its title, text (long ones fold) and files. */
export function UpdateBody({ update }: { update: Attachment }) {
  return (
    <>
      <Heading level={3} size="heading">
        <span dir="auto">{update.title}</span>
      </Heading>
      {update.body && (
        <ExpandableText lines={4} className="expandable-fade">
          <RichText text={update.body} />
        </ExpandableText>
      )}
      <Files files={update.files} />
    </>
  );
}

// Attachments ----------------------------------------------------------------

/** An icon for what an attachment holds, by its type. */
const KIND_ICON = new Map<string, HypercertsIcon>([
  ["report", FileText],
  ["audit", FileText],
  ["methodology", FileText],
  ["document", FileText],
  ["evidence", AttachmentIcon],
  ["audio", AudioLines],
  ["soundscape", AudioLines],
  ["photo", ImageIcon],
  ["gallery", ImageIcon],
  ["testimonial", Feed],
]);

/**
 * An attachment in a timeline post, whose line already says its kind and
 * date: its icon, its title (a document's opens it), the opened file's kind
 * ("PDF"); pictures and recordings show below.
 */
export function AttachmentBody({ attachment }: { attachment: Attachment }) {
  const Icon = KIND_ICON.get(attachment.kind) ?? AttachmentIcon;
  const main = attachment.files.find((file) => !file.thumbnail && !file.audio);
  const rest = attachment.files.filter((file) => file !== main);
  return (
    <div className="attachment">
      <span className="record-thumb">
        <Icon size={16} aria-hidden />
      </span>
      <span className="attachment-text">
        {main ? (
          <a
            href={main.href}
            target="_blank"
            rel="ugc nofollow noopener noreferrer"
            className="attachment-title"
            dir="auto"
          >
            {attachment.title}
            <span className="visually-hidden"> (opens in a new tab)</span>
          </a>
        ) : (
          <span className="attachment-title" dir="auto">
            {attachment.title}
          </span>
        )}
        {main?.label && <span className="attachment-meta">{main.label}</span>}
        {rest.length > 0 && <Files files={rest} />}
      </span>
    </div>
  );
}
