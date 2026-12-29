"use server";

// Create, edit, and delete Updates (`org.hypercerts.context.attachment` with
// `contentType: "update"`) on a project or activity using
// `@hypercerts-org/sdk/context`.

import { l } from "@atproto/lex";
import { org } from "@hypercerts-org/lexicon";
import { createAttachment, deleteAttachment, updateAttachment } from "@hypercerts-org/sdk/context";
import type { DescriptionDraft } from "@/lib/forms/description-draft";
import { normalizeUrl } from "@/lib/safe-url";
import { withinRateLimit } from "@/server/http/rate-limit";
import { tags } from "@/server/hypercerts/cache";
import { attachmentIndexed, getIndexedAttachmentCid } from "@/server/hypercerts/queries";
import {
  atUri,
  cid,
  description,
  did,
  newImage,
  parseInput,
  rkey,
  text,
  webAddress,
} from "@/server/hypercerts/write/action-input";
import { toDescription } from "@/server/hypercerts/write/description-input";
import { waitAndExpire } from "@/server/hypercerts/write/index-refresh";
import {
  classifyAttachmentContentEntry,
  readRepositoryFor,
  type StoredUpdateImage,
} from "@/server/hypercerts/write/repo-reads";
import { editFailureReason, sdkContext, writeTo } from "@/server/hypercerts/write/sdk";
import { authorizeWrite } from "@/server/hypercerts/write/write-access";
import {
  type ActionFailed,
  type ActionFailure,
  failed,
  invalidInput,
  tooFast,
} from "@/server/hypercerts/write/write-messages";
import { trackServerEvent } from "@/server/telemetry/analytics";

const ATTACHMENT = org.hypercerts.context.attachment.$type;
const UPDATE_RATE_LIMIT = 30;

/** The form's values. */
export type UpdateDraft = {
  title: string;
  shortDescription: string;
  description: DescriptionDraft;
  links: string[];
  /** Photos already on the update (editing) that stay. */
  keptImages: StoredUpdateImage[];
  /** Photos added here. */
  newPhotos: File[];
};

// The form tells people what to fix. This only refuses what the form wouldn't
// send; the SDK checks the record itself.
const DRAFT = l.object({
  title: text,
  shortDescription: text,
  description,
  links: l.array(webAddress),
  keptImages: l.array(l.object({ cid, thumbnailUrl: text })),
  newPhotos: l.array(newImage),
});
const PUBLISH_INPUT = l.object({ repo: did, subjectUri: atUri, draft: DRAFT });
const SAVE_INPUT = l.object({
  repo: did,
  rkey,
  expectedCid: cid,
  subjectUri: atUri,
  draft: DRAFT,
  keptDescription: l.boolean(),
});
const DELETE_INPUT = l.object({ repo: did, rkey, subjectUri: atUri });

type UpdateFailure = ActionFailure | "conflict";
type UpdateFailed = ActionFailed<UpdateFailure>;

export type PublishUpdateResult = { ok: true; uri: string; indexed: boolean } | UpdateFailed;
export type SaveUpdateResult =
  { ok: true; uri: string; cid: string; indexed: boolean } | UpdateFailed;
export type DeleteUpdateResult = { ok: true; indexed: boolean } | UpdateFailed;

const MESSAGES: Record<UpdateFailure, string> = {
  "signed-out": "Your session has ended. Sign in again to continue.",
  conflict: "This update was changed somewhere else. Reload and try again.",
  forbidden: "You don't have permission to change updates for this account.",
  invalid: "The update couldn't be saved as entered.",
  unknown: "We couldn't confirm whether the change was saved. Reload to check.",
  unavailable: "Couldn't save right now. Please try again.",
};

/** Posting needs only membership, so its refusal says so. */
const POST_FORBIDDEN = "You can't post updates for this account. Check that you're still a member.";

/** The draft's links, complete, without the rows left empty. */
const linkUrls = (links: string[]) => links.flatMap((link) => normalizeUrl(link) ?? []);

/** Cache tags an update on `subjectUri` by `repo` changes. */
function updateTags(subjectUri: string, repo: string) {
  return [tags.context(subjectUri), tags.project(subjectUri), tags.feed(repo)];
}

/** Authorizes an update write and enforces the per-session update rate limit. */
async function authorizeUpdate(repo: l.DidString, role: "member" | "editor", messages = MESSAGES) {
  const access = await authorizeWrite(repo, role);
  if (!access.ok) return failed(access.reason, messages);
  if (!(await withinRateLimit(`write:update:${access.session.did}`, UPDATE_RATE_LIMIT))) {
    return tooFast();
  }
  return access;
}

/** Publishes a new `contentType: "update"` attachment on a project or activity. */
export async function publishUpdate(input: {
  repo: string;
  subjectUri: string;
  draft: UpdateDraft;
}): Promise<PublishUpdateResult> {
  const checked = parseInput(PUBLISH_INPUT, input);
  if (!checked) return failed("invalid", MESSAGES);
  const { repo, subjectUri, draft } = checked;

  try {
    const access = await authorizeUpdate(repo, "member", {
      ...MESSAGES,
      forbidden: POST_FORBIDDEN,
    });
    if (!access.ok) return access;
    const { session } = access;

    const content = [...draft.newPhotos, ...linkUrls(draft.links)];
    const created = await createAttachment(
      await sdkContext(session),
      {
        title: draft.title.trim(),
        contentType: "update",
        subjects: [{ uri: subjectUri }],
        shortDescription: draft.shortDescription.trim() || undefined,
        description: toDescription(draft.description) ?? undefined,
        content: content.length > 0 ? content : undefined,
      },
      writeTo(session, repo),
    );

    const indexed = await waitAndExpire(
      () => attachmentIndexed(created.uri),
      updateTags(subjectUri, repo),
    );
    await trackServerEvent("Create update", {
      props: { scope: access.asOrg ? "organization" : "personal" },
    });
    return { ok: true, uri: created.uri, indexed };
  } catch (err) {
    return failed(editFailureReason(err, "update publish"), MESSAGES);
  }
}

/** The stored files that stay: the pictures in `keptImages`, and any file that is no picture. */
function keptFiles(repo: string, content: unknown, keptImages: Set<string>) {
  const entries = Array.isArray(content) ? content : [];
  return entries.flatMap((entry) => {
    const file = classifyAttachmentContentEntry(repo, entry);
    const kept = file.kind === "other-blob" || (file.kind === "image" && keptImages.has(file.cid));
    return kept ? [{ blobCid: file.cid }] : [];
  });
}

/** Saves edits to an existing update record using compare-and-swap on its CID. */
export async function saveUpdate(input: {
  repo: string;
  rkey: string;
  expectedCid: string;
  subjectUri: string;
  draft: UpdateDraft;
  /** Whether the stored description stays, as the form can't show it. */
  keptDescription: boolean;
}): Promise<SaveUpdateResult> {
  const checked = parseInput(SAVE_INPUT, input);
  if (!checked) return failed("invalid", MESSAGES);
  const { repo, rkey, expectedCid, subjectUri, draft, keptDescription } = checked;

  try {
    const access = await authorizeUpdate(repo, "editor");
    if (!access.ok) return access;
    const { session } = access;
    const repository = await readRepositoryFor(session, repo);

    const current = await repository.getRecord(ATTACHMENT, rkey);
    if (!current) {
      return invalidInput("This update no longer exists.");
    }

    const keptImages = new Set(draft.keptImages.map((image) => image.cid));
    const content = [
      ...keptFiles(repo, current.value.content, keptImages),
      ...draft.newPhotos,
      ...linkUrls(draft.links),
    ];
    const uri = `at://${repo}/${ATTACHMENT}/${rkey}`;
    const stored = await updateAttachment(
      await sdkContext(session),
      {
        attachment: { uri, cid: expectedCid },
        title: draft.title.trim(),
        shortDescription: draft.shortDescription.trim() || null,
        description: keptDescription ? undefined : toDescription(draft.description),
        content: content.length > 0 ? content : null,
      },
      writeTo(session, repo),
    );

    const indexed = await waitAndExpire(
      async () => (await getIndexedAttachmentCid(stored.uri)) === stored.cid,
      updateTags(subjectUri, repo),
    );
    await trackServerEvent("Edit update", {
      props: { scope: access.asOrg ? "organization" : "personal" },
    });
    return { ok: true, uri: stored.uri, cid: stored.cid, indexed };
  } catch (err) {
    return failed(editFailureReason(err, "update save"), MESSAGES);
  }
}

/** Deletes an update record (`org.hypercerts.context.attachment`) from `repo`. */
export async function deleteUpdate(input: {
  repo: string;
  rkey: string;
  subjectUri: string;
}): Promise<DeleteUpdateResult> {
  const checked = parseInput(DELETE_INPUT, input);
  if (!checked) return invalidInput("Invalid update reference.");
  const { repo, subjectUri } = checked;

  try {
    const access = await authorizeUpdate(repo, "editor");
    if (!access.ok) return access;
    const { session } = access;

    const uri = `at://${repo}/${ATTACHMENT}/${checked.rkey}`;
    await deleteAttachment(
      await sdkContext(session),
      { attachment: { uri } },
      writeTo(session, repo),
    );
    const indexed = await waitAndExpire(
      async () => !(await attachmentIndexed(uri)),
      updateTags(subjectUri, repo),
    );
    await trackServerEvent("Delete update", {
      props: { scope: access.asOrg ? "organization" : "personal" },
    });
    return { ok: true, indexed };
  } catch (err) {
    return failed(editFailureReason(err, "update delete"), MESSAGES);
  }
}
