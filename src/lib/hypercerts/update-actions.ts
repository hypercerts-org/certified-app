"use server";

// Create, edit, and delete Updates (`org.hypercerts.context.attachment` with
// `contentType: "update"`) on a project or activity using
// `@hypercerts-org/sdk/context`.

import type { l } from "@atproto/lex";
import { org } from "@hypercerts-org/lexicon";
import {
  createAttachment,
  deleteAttachment,
  type UpdateAttachmentContentItem,
  updateAttachment,
} from "@hypercerts-org/sdk/context";
import { updateTag } from "next/cache";
import { getOAuthSession } from "@/lib/auth/dal";
import { canEdit, isMember } from "@/lib/cgs";
import { characters } from "@/lib/form-rules";
import { tags } from "@/lib/hypercerts/cache";
import { waitForIndex } from "@/lib/hypercerts/index-wait";
import { attachmentIndexed, getIndexedAttachmentCid } from "@/lib/hypercerts/queries";
import {
  classifyAttachmentContentEntry,
  type EditableUpdate,
  editableRepository,
  getAttachmentForEditing,
} from "@/lib/hypercerts/repo-reads";
import { editFailureReason, sdkContext, type WriteFailure, writeTo } from "@/lib/hypercerts/sdk";
import { detectImageMime } from "@/lib/image-mime";
import { safeUrl } from "@/lib/safe-url";
import { isAtUri, isDid, isRkey } from "@/lib/validate";

const ATTACHMENT = org.hypercerts.context.attachment.$type;
const MAX_TITLE_BYTES = 256;
const MAX_SHORT_GRAPHEMES = 300;
const MAX_SHORT_BYTES = 3_000;
const MAX_DESC_GRAPHEMES = 25_000;
const MAX_DESC_BYTES = 250_000;
const MAX_IMAGE_BYTES = 10_000_000;
const MAX_IMAGES = 10;
const MAX_LINKS = 20;

const encoder = new TextEncoder();

export type UpdateActionFailure = {
  ok: false;
  reason: WriteFailure | "signed-out" | "conflict";
  message: string;
};

export type PublishUpdateResult = { ok: true; uri: string; indexed: boolean } | UpdateActionFailure;
export type LoadUpdateResult = { ok: true; update: EditableUpdate } | UpdateActionFailure;
export type SaveUpdateResult =
  | { ok: true; uri: string; cid: string; indexed: boolean }
  | UpdateActionFailure;
export type DeleteUpdateResult = { ok: true; indexed: boolean } | UpdateActionFailure;

const MESSAGES: Record<UpdateActionFailure["reason"], string> = {
  "signed-out": "Your session has ended. Sign in again to continue.",
  conflict: "This update was changed somewhere else. Reload and try again.",
  forbidden: "You don't have permission to change updates for this account.",
  invalid: "The update couldn't be saved as entered.",
  unknown: "We couldn't confirm whether the change was saved. Reload to check.",
  unavailable: "Couldn't save right now. Please try again.",
};

function mapError(err: unknown, label: string): UpdateActionFailure {
  const reason = editFailureReason(err, `update ${label}`);
  return { ok: false, reason, message: MESSAGES[reason] };
}

function parseJsonStringArray(raw: FormDataEntryValue | null, max: number): string[] | null {
  if (raw === null || raw === "") return [];
  if (typeof raw !== "string") return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length > max) return null;
    if (!parsed.every((item): item is string => typeof item === "string")) return null;
    return parsed;
  } catch {
    return null;
  }
}

function validateTextFields(
  title: string,
  shortDescription: string,
  description: string | undefined,
): string | null {
  const trimmedTitle = title.trim();
  if (!trimmedTitle) return "Add a title for this update.";
  if (encoder.encode(trimmedTitle).length > MAX_TITLE_BYTES) {
    return "Title is too long (at most 256 bytes).";
  }
  const trimmedShort = shortDescription.trim();
  if (
    characters(trimmedShort) > MAX_SHORT_GRAPHEMES ||
    encoder.encode(trimmedShort).length > MAX_SHORT_BYTES
  ) {
    return `Summary can be at most ${MAX_SHORT_GRAPHEMES} characters.`;
  }
  if (description !== undefined) {
    const trimmedDesc = description.trim();
    if (
      characters(trimmedDesc) > MAX_DESC_GRAPHEMES ||
      encoder.encode(trimmedDesc).length > MAX_DESC_BYTES
    ) {
      return "Details are too long.";
    }
  }
  return null;
}

function validateLinks(
  links: string[],
): { ok: true; cleaned: string[] } | { ok: false; message: string } {
  const cleaned: string[] = [];
  for (const raw of links) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    if (!safeUrl(trimmed)) {
      return { ok: false, message: `Link "${trimmed}" must be a valid http(s) URL.` };
    }
    cleaned.push(trimmed);
  }
  if (cleaned.length > MAX_LINKS) {
    return { ok: false, message: `Add at most ${MAX_LINKS} links.` };
  }
  return { ok: true, cleaned };
}

async function readImageFiles(
  entries: FormDataEntryValue[],
  maxCount: number,
): Promise<
  | { ok: true; images: { bytes: Uint8Array; mimeType: string; blob: Blob }[] }
  | { ok: false; message: string }
> {
  const blobs: Blob[] = [];
  for (const entry of entries) {
    if (entry instanceof Blob && entry.size > 0) blobs.push(entry);
  }
  if (blobs.length > maxCount) {
    return { ok: false, message: `Attach at most ${MAX_IMAGES} images.` };
  }
  const images: { bytes: Uint8Array; mimeType: string; blob: Blob }[] = [];
  for (const file of blobs) {
    if (file.size > MAX_IMAGE_BYTES) {
      return { ok: false, message: "Each image must be under 10 MB." };
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    const mimeType = detectImageMime(bytes);
    if (!mimeType) {
      return { ok: false, message: "Unsupported image format. Use JPEG, PNG, or WebP." };
    }
    images.push({
      bytes,
      mimeType,
      blob: new Blob([bytes], { type: mimeType }),
    });
  }
  return { ok: true, images };
}

function expireUpdateTags(subjectUri: string, repo: string) {
  updateTag(tags.context(subjectUri));
  updateTag(tags.project(subjectUri));
  updateTag(tags.feed(repo));
}

/** Publishes a new `contentType: "update"` attachment on a project or activity. */
export async function publishUpdate(formData: FormData): Promise<PublishUpdateResult> {
  const repo = formData.get("repo");
  const subjectUri = formData.get("subjectUri");
  const title = formData.get("title");
  const shortDescription = formData.get("shortDescription");
  const description = formData.get("description");
  const linksRaw = parseJsonStringArray(formData.get("links"), MAX_LINKS);

  if (
    typeof repo !== "string" ||
    !isDid(repo) ||
    typeof subjectUri !== "string" ||
    !isAtUri(subjectUri) ||
    typeof title !== "string" ||
    typeof shortDescription !== "string" ||
    typeof description !== "string" ||
    linksRaw === null
  ) {
    return { ok: false, reason: "invalid", message: MESSAGES.invalid };
  }

  const textProblem = validateTextFields(title, shortDescription, description);
  if (textProblem) return { ok: false, reason: "invalid", message: textProblem };

  const linksCheck = validateLinks(linksRaw);
  if (!linksCheck.ok) return { ok: false, reason: "invalid", message: linksCheck.message };

  const imagesCheck = await readImageFiles(formData.getAll("files"), MAX_IMAGES);
  if (!imagesCheck.ok) return { ok: false, reason: "invalid", message: imagesCheck.message };

  try {
    const session = await getOAuthSession();
    if (!session) return { ok: false, reason: "signed-out", message: MESSAGES["signed-out"] };
    if (!(await isMember(session, repo))) {
      return {
        ok: false,
        reason: "forbidden",
        message: "You can't post updates for this account. Check that you're still a member.",
      };
    }

    const content: (Blob | string)[] = [
      ...imagesCheck.images.map((img) => img.blob),
      ...linksCheck.cleaned,
    ];

    const created = await createAttachment(
      await sdkContext(session),
      {
        title: title.trim(),
        contentType: "update",
        subjects: [{ uri: subjectUri }],
        ...(shortDescription.trim() ? { shortDescription: shortDescription.trim() } : {}),
        ...(description.trim() ? { description: description.trim() } : {}),
        ...(content.length > 0 ? { content } : {}),
      },
      writeTo(session, repo),
    );

    const indexed = await waitForIndex(() => attachmentIndexed(created.uri));
    expireUpdateTags(subjectUri, repo);
    return { ok: true, uri: created.uri, indexed };
  } catch (err) {
    return mapError(err, "publish");
  }
}

/** Loads an existing update record from its authoritative PDS for editing. */
export async function loadUpdateForEditing(input: {
  repo: string;
  rkey: string;
}): Promise<LoadUpdateResult> {
  if (
    typeof input?.repo !== "string" ||
    !isDid(input.repo) ||
    typeof input?.rkey !== "string" ||
    !isRkey(input.rkey)
  ) {
    return { ok: false, reason: "invalid", message: "Invalid update reference." };
  }

  try {
    const session = await getOAuthSession();
    if (!session) return { ok: false, reason: "signed-out", message: MESSAGES["signed-out"] };
    const repository = await editableRepository(session, input.repo as l.DidString);
    if (!repository) return { ok: false, reason: "forbidden", message: MESSAGES.forbidden };

    const update = await getAttachmentForEditing(repository, input.rkey);
    if (!update) {
      return { ok: false, reason: "invalid", message: "This update no longer exists." };
    }
    return { ok: true, update };
  } catch (err) {
    return mapError(err, "load");
  }
}

/** Saves edits to an existing update record using compare-and-swap on its CID. */
export async function saveUpdate(formData: FormData): Promise<SaveUpdateResult> {
  const repo = formData.get("repo");
  const rkey = formData.get("rkey");
  const expectedCid = formData.get("expectedCid");
  const subjectUri = formData.get("subjectUri");
  const title = formData.get("title");
  const shortDescription = formData.get("shortDescription");
  const descriptionRaw = formData.get("description");
  const keptRaw = parseJsonStringArray(formData.get("keptImageCids"), MAX_IMAGES);
  const linksRaw = parseJsonStringArray(formData.get("links"), MAX_LINKS);

  if (
    typeof repo !== "string" ||
    !isDid(repo) ||
    typeof rkey !== "string" ||
    !isRkey(rkey) ||
    typeof expectedCid !== "string" ||
    !expectedCid ||
    typeof subjectUri !== "string" ||
    !isAtUri(subjectUri) ||
    typeof title !== "string" ||
    typeof shortDescription !== "string" ||
    (descriptionRaw !== null && typeof descriptionRaw !== "string") ||
    keptRaw === null ||
    linksRaw === null
  ) {
    return { ok: false, reason: "invalid", message: MESSAGES.invalid };
  }

  const description = descriptionRaw === null ? undefined : descriptionRaw;
  const textProblem = validateTextFields(title, shortDescription, description);
  if (textProblem) return { ok: false, reason: "invalid", message: textProblem };

  const linksCheck = validateLinks(linksRaw);
  if (!linksCheck.ok) return { ok: false, reason: "invalid", message: linksCheck.message };

  const remainingSlots = Math.max(0, MAX_IMAGES - keptRaw.length);
  const imagesCheck = await readImageFiles(formData.getAll("files"), remainingSlots);
  if (!imagesCheck.ok) return { ok: false, reason: "invalid", message: imagesCheck.message };

  try {
    const session = await getOAuthSession();
    if (!session) return { ok: false, reason: "signed-out", message: MESSAGES["signed-out"] };
    const repository = await editableRepository(session, repo as l.DidString);
    if (!repository) return { ok: false, reason: "forbidden", message: MESSAGES.forbidden };

    const current = await repository.getRecord(ATTACHMENT, rkey);
    if (!current) {
      return { ok: false, reason: "invalid", message: "This update no longer exists." };
    }

    // Preserve selected existing images and any non-image blobs (e.g. PDFs) by blobCid.
    const keptSet = new Set(keptRaw);
    const preservedBlobs: UpdateAttachmentContentItem[] = [];
    if (Array.isArray(current.value.content)) {
      for (const entry of current.value.content) {
        const parsed = classifyAttachmentContentEntry(repo, entry);
        if (parsed.kind === "image" && keptSet.has(parsed.cid)) {
          preservedBlobs.push({ blobCid: parsed.cid });
        } else if (parsed.kind === "other-blob") {
          preservedBlobs.push({ blobCid: parsed.cid });
        }
      }
    }

    const content: UpdateAttachmentContentItem[] = [
      ...preservedBlobs,
      ...imagesCheck.images.map((img) => img.blob),
      ...linksCheck.cleaned,
    ];

    const uri = `at://${repo}/${ATTACHMENT}/${rkey}`;
    const stored = await updateAttachment(
      await sdkContext(session),
      {
        attachment: { uri, cid: expectedCid },
        title: title.trim(),
        shortDescription: shortDescription.trim() || null,
        ...(description === undefined ? {} : { description: description.trim() || null }),
        content: content.length > 0 ? content : null,
      },
      writeTo(session, repo),
    );

    const indexed = await waitForIndex(
      async () => (await getIndexedAttachmentCid(stored.uri)) === stored.cid,
    );
    expireUpdateTags(subjectUri, repo);
    return { ok: true, uri: stored.uri, cid: stored.cid, indexed };
  } catch (err) {
    return mapError(err, "save");
  }
}

/** Deletes an update record (`org.hypercerts.context.attachment`) from `repo`. */
export async function deleteUpdate(input: {
  repo: string;
  rkey: string;
  subjectUri: string;
}): Promise<DeleteUpdateResult> {
  if (
    typeof input?.repo !== "string" ||
    !isDid(input.repo) ||
    typeof input?.rkey !== "string" ||
    !isRkey(input.rkey) ||
    typeof input?.subjectUri !== "string" ||
    !isAtUri(input.subjectUri)
  ) {
    return { ok: false, reason: "invalid", message: "Invalid update reference." };
  }

  try {
    const session = await getOAuthSession();
    if (!session) return { ok: false, reason: "signed-out", message: MESSAGES["signed-out"] };
    if (!(await canEdit(session, input.repo))) {
      return { ok: false, reason: "forbidden", message: MESSAGES.forbidden };
    }

    const uri = `at://${input.repo}/${ATTACHMENT}/${input.rkey}`;
    await deleteAttachment(
      await sdkContext(session),
      { attachment: { uri } },
      writeTo(session, input.repo),
    );
    const indexed = await waitForIndex(async () => !(await attachmentIndexed(uri)));
    expireUpdateTags(input.subjectUri, input.repo);
    return { ok: true, indexed };
  } catch (err) {
    return mapError(err, "delete");
  }
}
