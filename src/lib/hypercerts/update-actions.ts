"use server";

// Create, edit, and delete Updates (`org.hypercerts.context.attachment` with
// `contentType: "update"`) on a project or activity. Creation goes through
// `@hypercerts-org/sdk/context`; editing and deletion go through `writes.ts`
// (compare-and-swap on CID) until the SDK supports attachment edits/deletes.

import { jsonToLex, type LexMap, type l } from "@atproto/lex";
import { uploadBlob } from "@hypercerts-org/sdk/blob";
import { createAttachment, type LeafletDocument } from "@hypercerts-org/sdk/context";
import { updateTag } from "next/cache";
import { getOAuthSession } from "@/lib/auth/dal";
import { isMember } from "@/lib/cgs";
import { characters } from "@/lib/form-rules";
import { tags } from "@/lib/hypercerts/cache";
import { waitForIndex } from "@/lib/hypercerts/index-wait";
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
import { sdkContext, type WriteFailure, writeFailure, writeTo } from "@/lib/hypercerts/sdk";
import { formatDate } from "@/lib/hypercerts/views";
import {
  deleteAttachmentRecord,
  editableRepository,
  updateAttachmentRecord,
  WriteError,
} from "@/lib/hypercerts/writes";
import { detectImageMime } from "@/lib/image-mime";
import { asLinearDocument, isEmptyLinearDocument } from "@/lib/leaflet/guards";
import { richTextOf } from "@/lib/rich-text";
import { normalizeUrl } from "@/lib/safe-url";
import { isAtUri, isDid, isRkey } from "@/lib/validate";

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
  if (err instanceof WriteError) {
    return {
      ok: false,
      reason: err.reason,
      message: err.reason === "invalid" ? err.message : MESSAGES[err.reason],
    };
  }
  const reason = writeFailure(err, `update ${label}`);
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
  | { ok: true; present: true; lex: LexMap | null }
  | { ok: false; message: string } {
  if (raw === null || raw === "") return { ok: true, present: false };
  if (typeof raw !== "string") return { ok: false, message: MESSAGES.invalid };
  if (encoder.encode(raw).length > MAX_DESC_BYTES) {
    return { ok: false, message: "Description is too long." };
  }
  try {
    const doc = asLinearDocument(JSON.parse(raw));
    if (!doc) return { ok: false, message: MESSAGES.invalid };
    if (doc.blocks.length > 200) {
      return { ok: false, message: "Description has too many blocks." };
    }
    if (isEmptyLinearDocument(doc)) {
      return { ok: true, present: true, lex: null };
    }
    const lex = jsonToLex(doc as unknown as Parameters<typeof jsonToLex>[0]) as LexMap;
    return { ok: true, present: true, lex };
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
      return "Description is too long.";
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
    const session = await getOAuthSession();
    if (!session) return { ok: false, reason: "signed-out", message: MESSAGES["signed-out"] };
    if (!(await isMember(session, repo))) {
      return {
        ok: false,
        reason: "forbidden",
        message: "You can't post updates for this account. Check that you're still a member.",
      };
    }

    const imagesCheck = await readImageFiles(formData.getAll("files"), MAX_IMAGES);
    if (!imagesCheck.ok) return { ok: false, reason: "invalid", message: imagesCheck.message };

    const content: (Blob | string)[] = [
      ...imagesCheck.images.map((img) => img.blob),
      ...linksCheck.cleaned,
    ];

    const descriptionInput: string | LeafletDocument | undefined = descriptionDocCheck.present
      ? ((descriptionDocCheck.lex as unknown as LeafletDocument | null) ?? undefined)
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

    const indexed = await waitForIndex(() => attachmentIndexed(created.uri));
    if (indexed) {
      expireUpdateTags(subjectUri, repo);
    } else {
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
    const session = await getOAuthSession();
    if (!session) return { ok: false, reason: "signed-out", message: MESSAGES["signed-out"] };
    const repository = await editableRepository(session, repo as l.DidString);
    if (!repository) return { ok: false, reason: "forbidden", message: MESSAGES.forbidden };

    const imagesCheck = await readImageFiles(formData.getAll("files"), remainingSlots);
    if (!imagesCheck.ok) return { ok: false, reason: "invalid", message: imagesCheck.message };

    const addedImages: Awaited<ReturnType<typeof uploadBlob>>[] = [];
    if (imagesCheck.images.length > 0) {
      const context = await sdkContext(session);
      const target = writeTo(session, repo);
      for (const img of imagesCheck.images) {
        const ref = await uploadBlob(context, img.bytes, {
          mimeType: img.mimeType,
          ...target,
        });
        addedImages.push(ref);
      }
    }

    const descriptionPatch: string | LexMap | undefined = descriptionDocCheck.present
      ? (descriptionDocCheck.lex ?? "")
      : description;

    const stored = await updateAttachmentRecord(repository, rkey, expectedCid, {
      title,
      shortDescription,
      description: descriptionPatch,
      keptImageCids: new Set(keptRaw),
      addedImages,
      links: linksCheck.cleaned,
    });

    const indexed = await waitForIndex(
      async () => (await getIndexedAttachmentCid(stored.uri)) === stored.cid,
    );
    if (indexed) {
      await clearPendingUpdate(subjectUri, stored.uri);
      expireUpdateTags(subjectUri, repo);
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
    const repository = await editableRepository(session, input.repo as l.DidString);
    if (!repository) return { ok: false, reason: "forbidden", message: MESSAGES.forbidden };

    await deleteAttachmentRecord(repository, input.rkey);
    const uri = `at://${input.repo}/org.hypercerts.context.attachment/${input.rkey}`;
    const indexed = await waitForIndex(async () => !(await attachmentIndexed(uri)));
    if (indexed) {
      await clearPendingUpdate(input.subjectUri, uri);
      expireUpdateTags(input.subjectUri, input.repo);
    } else {
      await recordPendingUpdateDelete(input.subjectUri, uri);
    }
    return { ok: true, indexed };
  } catch (err) {
    return mapError(err, "delete");
  }
}
