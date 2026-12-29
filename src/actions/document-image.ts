"use server";

// Uploading a picture placed in a description (a Leaflet document), before the
// project or update it belongs to is saved.

import { l } from "@atproto/lex";
import { uploadBlob } from "@hypercerts-org/sdk/blob";
import { lexiconLimits } from "@/lib/generated/lexicon-limits";
import type { LeafletBlobRef } from "@/lib/leaflet/types";
import type { Did } from "@/lib/records/identifiers";
import { did, parseInput } from "@/server/hypercerts/write/action-input";
import { getSdkContext, getWriteFailure, getWriteOptions } from "@/server/hypercerts/write/sdk";
import { authorizeWrite } from "@/server/hypercerts/write/write-access";
import {
  type ActionFailed,
  type ActionFailure,
  buildFailure,
} from "@/server/hypercerts/write/write-messages";

const EMBEDDED_IMAGE = lexiconLimits["pub.leaflet.blocks.image"].image;

const UPLOAD_INPUT = l.object({
  repo: did,
  file: l.custom(
    (value): value is Blob => value instanceof Blob && value.size <= EMBEDDED_IMAGE.maxSize,
    "image",
  ),
});

const MESSAGES: Record<ActionFailure, string> = {
  "signed-out": "Your session has ended. Sign in again to add images.",
  forbidden: "You can't add images for this account. Check that you're still a member.",
  invalid: "Embedded images must be 1 MB or smaller.",
  unknown: "We couldn't confirm whether the image was uploaded. Please try again.",
  unavailable: "The image couldn't be uploaded right now. Please try again.",
};

/** Uploads `file` to account `repo`, for a description to show. */
export async function uploadDocumentImage(
  repo: Did,
  file: File,
): Promise<{ ok: true; blob: LeafletBlobRef } | ActionFailed> {
  const checked = parseInput(UPLOAD_INPUT, { repo, file });
  if (!checked) return buildFailure("invalid", MESSAGES);
  try {
    const access = await authorizeWrite(checked.repo, "member");
    if (!access.ok) return buildFailure(access.reason, MESSAGES);
    const { session } = access;

    const context = await getSdkContext(session);
    const writeOptions = getWriteOptions(session, checked.repo);
    const { ref, mimeType, size } = await uploadBlob(context, file, writeOptions);
    return { ok: true, blob: { $type: "blob", ref: { $link: ref.toString() }, mimeType, size } };
  } catch (err) {
    return buildFailure(getWriteFailure(err, "upload document image"), MESSAGES);
  }
}
