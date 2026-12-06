"use server";

// Create, edit, and delete Updates (`org.hypercerts.context.attachment` with
// `contentType: "update"`) on a project or activity using
// `@hypercerts-org/sdk/context`.

import { jsonToLex, l } from "@atproto/lex";
import { org } from "@hypercerts-org/lexicon";
import {
  createAttachment,
  deleteAttachment,
  type LeafletDocument,
  type UpdateAttachmentContentItem,
  updateAttachment,
} from "@hypercerts-org/sdk/context";
import { stringFieldValidator } from "@/lib/form-rules";
import { atUri, did, parseInput, rkey } from "@/lib/hypercerts/action-input";
import { tags } from "@/lib/hypercerts/cache";
import { waitAndExpire } from "@/lib/hypercerts/index-refresh";
import {
  clearPendingUpdate,
  recordPendingUpdate,
  recordPendingUpdateDelete,
} from "@/lib/hypercerts/pending-writes";
import {
  attachmentIndexed,
  getActorCards,
  getIndexedAttachmentCid,
} from "@/lib/hypercerts/queries";
import {
  classifyAttachmentContentEntry,
  type EditableUpdate,
  getAttachmentForEditing,
  readRepositoryFor,
} from "@/lib/hypercerts/repo-reads";
import { editFailureReason, sdkContext, type WriteFailure, writeTo } from "@/lib/hypercerts/sdk";
import { formatDate } from "@/lib/hypercerts/views";
import { authorizeWrite } from "@/lib/hypercerts/write-access";
import { sniffImage } from "@/lib/image-mime";
import { asLinearDocument, isEmptyLinearDocument } from "@/lib/leaflet/guards";
import { richTextOf } from "@/lib/rich-text";
import { normalizeUrl } from "@/lib/safe-url";
import { isAtUri, isDid, isRkey } from "@/lib/validate";

const ATTACHMENT = org.hypercerts.context.attachment.$type;
const MAX_DESC_BYTES = 250_000;
const MAX_IMAGE_BYTES = 10_000_000;
const MAX_IMAGES = 10;
const MAX_LINKS = 20;
const encoder = new TextEncoder();

// An update's text limits: its title in bytes; its summary and details in
// characters (graphemes) and bytes.
const checkUpdate = {
  title: stringFieldValidator({ maxLength: 256 }),
  shortDescription: stringFieldValidator({ maxLength: 3_000, maxGraphemes: 300 }),
  description: stringFieldValidator({ maxLength: 250_000, maxGraphemes: 25_000 }),
};

const UPDATE_REF = l.object({ repo: did, rkey });
const DELETE_INPUT = l.object({ repo: did, rkey, subjectUri: atUri });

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

/** Posting needs only membership, so its refusal says so. */
const POST_FORBIDDEN = "You can't post updates for this account. Check that you're still a member.";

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

function parseDescriptionDoc(
  raw: FormDataEntryValue | null,
):
  | { ok: true; present: false }
  | { ok: true; present: true; doc: LeafletDocument | null }
  | { ok: false; message: string } {
  if (raw === null || raw === "") return { ok: true, present: false };
  if (typeof raw !== "string") return { ok: false, message: MESSAGES.invalid };
  if (encoder.encode(raw).length > MAX_DESC_BYTES) {
    return { ok: false, message: "Description is too long." };
  }
  try {
    const parsed = asLinearDocument(JSON.parse(raw));
    if (!parsed) return { ok: false, message: MESSAGES.invalid };
    if (parsed.blocks.length > 200) {
      return { ok: false, message: "Description has too many blocks." };
    }
    if (isEmptyLinearDocument(parsed)) {
      return { ok: true, present: true, doc: null };
    }
    const lex = jsonToLex(
      parsed as unknown as Parameters<typeof jsonToLex>[0],
    ) as unknown as LeafletDocument;
    return { ok: true, present: true, doc: lex };
  } catch {
    return { ok: false, message: MESSAGES.invalid };
  }
}

function validateTextFields(
  title: string,
  shortDescription: string,
  description: string | undefined,
): string | null {
  const trimmedTitle = title.trim();
  if (!trimmedTitle) return "Add a title for this update.";
  if (checkUpdate.title({ value: trimmedTitle })) return "Title is too long (at most 256 bytes).";
  if (checkUpdate.shortDescription({ value: shortDescription.trim() })) {
    return "Summary can be at most 300 characters.";
  }
  if (description !== undefined && checkUpdate.description({ value: description.trim() })) {
    return "Details are too long.";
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
    const normalized = normalizeUrl(trimmed);
    if (!normalized) {
      return { ok: false, message: `Link "${trimmed}" must be a valid URL.` };
    }
    cleaned.push(normalized);
  }
  if (cleaned.length > MAX_LINKS) {
    return { ok: false, message: `Add at most ${MAX_LINKS} links.` };
  }
  return { ok: true, cleaned };
}

async function readImageFiles(
  entries: FormDataEntryValue[],
  maxCount: number,
): Promise<{ ok: true; images: Blob[] } | { ok: false; message: string }> {
  const blobs: Blob[] = [];
  for (const entry of entries) {
    if (entry instanceof Blob && entry.size > 0) blobs.push(entry);
  }
  if (blobs.length > maxCount) {
    return { ok: false, message: `Attach at most ${MAX_IMAGES} images.` };
  }
  const images: Blob[] = [];
  for (const file of blobs) {
    if (file.size > MAX_IMAGE_BYTES) {
      return { ok: false, message: "Each image must be under 10 MB." };
    }
    const image = await sniffImage(file);
    if (!image) {
      return { ok: false, message: "Unsupported image format. Use JPEG, PNG, or WebP." };
    }
    images.push(image);
  }
  return { ok: true, images };
}

function linkLabelOf(href: string): string {
  try {
    return new URL(href).hostname.replace(/^www\./, "");
  } catch {
    return href;
  }
}

async function pendingUpdateAttachment(input: {
  uri: string;
  repo: string;
  subjectUri: string;
  title: string;
  shortDescription: string;
  description: unknown;
  links: string[];
}) {
  const cards = await getActorCards([input.repo]).catch(() => []);
  const author = cards.find((card) => card.did === input.repo) ?? {
    did: input.repo,
    handle: null,
    displayName: input.repo,
    description: null,
    avatarUrl: null,
    isOrganization: false,
  };
  const nowIso = new Date().toISOString();
  const short = input.shortDescription.trim();
  return {
    uri: input.uri,
    subjects: [input.subjectUri],
    author,
    time: Date.now(),
    kind: "update",
    title: input.title.trim() || "Untitled",
    date: formatDate(nowIso),
    body: richTextOf(input.description, input.repo) ?? (short ? richTextOf(short) : null),
    files: input.links.map((href) => ({ href, label: linkLabelOf(href) })),
  };
}

/** Cache tags an update on `subjectUri` by `repo` changes. */
function updateTags(subjectUri: string, repo: string) {
  return [tags.context(subjectUri), tags.project(subjectUri), tags.feed(repo)];
}

/** Publishes a new `contentType: "update"` attachment on a project or activity. */
export async function publishUpdate(formData: FormData): Promise<PublishUpdateResult> {
  const repo = formData.get("repo");
  const subjectUri = formData.get("subjectUri");
  const title = formData.get("title");
  const shortDescription = formData.get("shortDescription");
  const description = formData.get("description");
  const descriptionDocCheck = parseDescriptionDoc(formData.get("descriptionDoc"));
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
  if (!descriptionDocCheck.ok) {
    return { ok: false, reason: "invalid", message: descriptionDocCheck.message };
  }

  const textProblem = validateTextFields(
    title,
    shortDescription,
    descriptionDocCheck.present ? undefined : description,
  );
  if (textProblem) return { ok: false, reason: "invalid", message: textProblem };

  const linksCheck = validateLinks(linksRaw);
  if (!linksCheck.ok) return { ok: false, reason: "invalid", message: linksCheck.message };

  try {
    const access = await authorizeWrite(repo, "member");
    if (!access.ok) {
      const { reason } = access;
      return {
        ok: false,
        reason,
        message: reason === "forbidden" ? POST_FORBIDDEN : MESSAGES[reason],
      };
    }
    const { session } = access;

    const imagesCheck = await readImageFiles(formData.getAll("files"), MAX_IMAGES);
    if (!imagesCheck.ok) return { ok: false, reason: "invalid", message: imagesCheck.message };

    const content: (Blob | string)[] = [...imagesCheck.images, ...linksCheck.cleaned];
    const descriptionInput: string | LeafletDocument | undefined = descriptionDocCheck.present
      ? (descriptionDocCheck.doc ?? undefined)
      : description.trim() || undefined;

    const created = await createAttachment(
      await sdkContext(session),
      {
        title: title.trim(),
        contentType: "update",
        subjects: [{ uri: subjectUri }],
        ...(shortDescription.trim() ? { shortDescription: shortDescription.trim() } : {}),
        ...(descriptionInput ? { description: descriptionInput } : {}),
        ...(content.length > 0 ? { content } : {}),
      },
      writeTo(session, repo),
    );

    const indexed = await waitAndExpire(
      () => attachmentIndexed(created.uri),
      updateTags(subjectUri, repo),
    );
    if (!indexed) {
      await recordPendingUpdate(
        subjectUri,
        await pendingUpdateAttachment({
          uri: created.uri,
          repo,
          subjectUri,
          title,
          shortDescription,
          description: descriptionInput,
          links: linksCheck.cleaned,
        }),
      );
    }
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
  const ref = parseInput(UPDATE_REF, input);
  if (!ref) return { ok: false, reason: "invalid", message: "Invalid update reference." };

  try {
    const access = await authorizeWrite(ref.repo, "editor");
    if (!access.ok) return { ok: false, reason: access.reason, message: MESSAGES[access.reason] };
    const repository = await readRepositoryFor(access.session, ref.repo);

    const update = await getAttachmentForEditing(repository, ref.rkey);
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
  const descriptionDocCheck = parseDescriptionDoc(formData.get("descriptionDoc"));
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
  if (!descriptionDocCheck.ok) {
    return { ok: false, reason: "invalid", message: descriptionDocCheck.message };
  }

  const description = descriptionRaw === null ? undefined : descriptionRaw;
  const textProblem = validateTextFields(
    title,
    shortDescription,
    descriptionDocCheck.present ? undefined : description,
  );
  if (textProblem) return { ok: false, reason: "invalid", message: textProblem };

  const linksCheck = validateLinks(linksRaw);
  if (!linksCheck.ok) return { ok: false, reason: "invalid", message: linksCheck.message };

  const remainingSlots = Math.max(0, MAX_IMAGES - keptRaw.length);

  try {
    const access = await authorizeWrite(repo, "editor");
    if (!access.ok) return { ok: false, reason: access.reason, message: MESSAGES[access.reason] };
    const { session } = access;
    const repository = await readRepositoryFor(session, repo);

    const imagesCheck = await readImageFiles(formData.getAll("files"), remainingSlots);
    if (!imagesCheck.ok) return { ok: false, reason: "invalid", message: imagesCheck.message };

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
      ...imagesCheck.images,
      ...linksCheck.cleaned,
    ];
    const descriptionPatch: string | LeafletDocument | null | undefined =
      descriptionDocCheck.present
        ? descriptionDocCheck.doc
        : description === undefined
          ? undefined
          : description.trim() || null;

    const uri = `at://${repo}/${ATTACHMENT}/${rkey}`;
    const stored = await updateAttachment(
      await sdkContext(session),
      {
        attachment: { uri, cid: expectedCid },
        title: title.trim(),
        shortDescription: shortDescription.trim() || null,
        ...(descriptionPatch !== undefined ? { description: descriptionPatch } : {}),
        content: content.length > 0 ? content : null,
      },
      writeTo(session, repo),
    );

    const indexed = await waitAndExpire(
      async () => (await getIndexedAttachmentCid(stored.uri)) === stored.cid,
      updateTags(subjectUri, repo),
    );
    if (indexed) {
      await clearPendingUpdate(subjectUri, stored.uri);
    } else {
      await recordPendingUpdate(
        subjectUri,
        await pendingUpdateAttachment({
          uri: stored.uri,
          repo,
          subjectUri,
          title,
          shortDescription,
          description: descriptionPatch,
          links: linksCheck.cleaned,
        }),
      );
    }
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
  const checked = parseInput(DELETE_INPUT, input);
  if (!checked) return { ok: false, reason: "invalid", message: "Invalid update reference." };
  const { repo, subjectUri } = checked;

  try {
    const access = await authorizeWrite(repo, "editor");
    if (!access.ok) return { ok: false, reason: access.reason, message: MESSAGES[access.reason] };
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
    if (indexed) {
      await clearPendingUpdate(subjectUri, uri);
    } else {
      await recordPendingUpdateDelete(subjectUri, uri);
    }
    return { ok: true, indexed };
  } catch (err) {
    return mapError(err, "delete");
  }
}
