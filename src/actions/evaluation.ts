"use server";

// Delete an evaluation (`org.hypercerts.context.evaluation`) from the account's
// repository (personal PDS or organization via CGS) through `@hypercerts-org/sdk/context`.

import { l } from "@atproto/lex";
import { org } from "@hypercerts-org/lexicon";
import { deleteEvaluation as sdkDeleteEvaluation } from "@hypercerts-org/sdk/context";
import type { AtUri } from "@/lib/records/identifiers";
import { tags } from "@/server/hypercerts/cache";
import { isEvaluationIndexed } from "@/server/hypercerts/queries";
import { getDidFromUri } from "@/server/hypercerts/views";
import { atUri, createRecordUriSchema, parseInput } from "@/server/hypercerts/write/action-input";
import { waitAndExpire } from "@/server/hypercerts/write/index-refresh";
import { getSdkContext, getWriteFailure, getWriteOptions } from "@/server/hypercerts/write/sdk";
import { authorizeWrite } from "@/server/hypercerts/write/write-access";
import {
  type ActionFailed,
  buildFailure,
  getRecordMessages,
} from "@/server/hypercerts/write/write-messages";
import { trackServerEvent } from "@/server/telemetry/analytics";

const MAX_EVALUATION_SUBJECTS = 20;
const DELETE_MESSAGES = getRecordMessages("evaluation").delete;
const DELETE_INPUT = l.object({
  uri: createRecordUriSchema(org.hypercerts.context.evaluation.$type),
  subjectUris: l.optional(l.array(atUri, { maxLength: MAX_EVALUATION_SUBJECTS })),
});

export type DeleteEvaluationResult = { ok: true; indexed: boolean } | ActionFailed;

/**
 * Deletes evaluation `uri` (`org.hypercerts.context.evaluation`) from its
 * repository and expires the author's evaluations/feed cache (and every
 * subject's context cache when provided).
 */
export async function deleteEvaluation(input: {
  uri: AtUri;
  subjectUris?: AtUri[];
}): Promise<DeleteEvaluationResult> {
  const checked = parseInput(DELETE_INPUT, input);
  if (!checked) return buildFailure("invalid", DELETE_MESSAGES);
  const { uri, subjectUris } = checked;
  const repo = getDidFromUri(uri);

  let asOrganization = false;
  try {
    const access = await authorizeWrite(repo, "editor");
    asOrganization = access.asOrganization;
    if (!access.ok) return buildFailure(access.reason, DELETE_MESSAGES, asOrganization);
    const { session } = access;

    const context = await getSdkContext(session);
    const writeOptions = getWriteOptions(session, repo);
    await sdkDeleteEvaluation(context, { evaluation: { uri } }, writeOptions);

    const expireTags = [
      tags.evaluations(repo),
      tags.feed(repo),
      ...[...new Set(subjectUris ?? [])].map((subject) => tags.context(subject)),
    ];
    const indexed = await waitAndExpire(async () => !(await isEvaluationIndexed(uri)), expireTags);
    await trackServerEvent("Delete evaluation", {
      props: { scope: asOrganization ? "organization" : "personal" },
    });
    return { ok: true, indexed };
  } catch (err) {
    return buildFailure(getWriteFailure(err, "evaluation delete"), DELETE_MESSAGES, asOrganization);
  }
}
