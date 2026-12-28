"use server";

// Delete an evaluation (`org.hypercerts.context.evaluation`) from the account's
// repository (personal PDS or organization via CGS) through `@hypercerts-org/sdk/context`.

import { l } from "@atproto/lex";
import { org } from "@hypercerts-org/lexicon";
import { deleteEvaluation as sdkDeleteEvaluation } from "@hypercerts-org/sdk/context";
import { isDid, isRkey } from "@/lib/records/validate";
import { tags } from "@/server/hypercerts/cache";
import { evaluationIndexed } from "@/server/hypercerts/queries";
import { collectionOf, didOf, rkeyOf } from "@/server/hypercerts/views";
import { atUri, parseInput } from "@/server/hypercerts/write/action-input";
import { waitAndExpire } from "@/server/hypercerts/write/index-refresh";
import { sdkContext, writeFailure, writeTo } from "@/server/hypercerts/write/sdk";
import { authorizeWrite } from "@/server/hypercerts/write/write-access";
import {
  type ActionFailed,
  failed,
  recordMessages,
} from "@/server/hypercerts/write/write-messages";
import { trackServerEvent } from "@/server/telemetry/analytics";
import { withinRateLimit } from "@/server/valkey";

const EVALUATION_COLLECTION = org.hypercerts.context.evaluation.$type;
const EVALUATION_RATE_LIMIT = 30;
const MAX_EVALUATION_SUBJECTS = 20;
const DELETE_MESSAGES = recordMessages("evaluation").delete;
const DELETE_INPUT = l.object({
  uri: atUri,
  subjectUris: l.optional(l.array(atUri, { maxLength: MAX_EVALUATION_SUBJECTS })),
});

export type DeleteEvaluationResult = { ok: true; indexed: boolean } | ActionFailed;

/**
 * Deletes evaluation `uri` (`org.hypercerts.context.evaluation`) from its
 * repository and expires the author's evaluations/feed cache (and every
 * subject's context cache when provided).
 */
export async function deleteEvaluation(input: {
  uri: string;
  subjectUris?: string[];
}): Promise<DeleteEvaluationResult> {
  const checked = parseInput(DELETE_INPUT, input);
  if (!checked || collectionOf(checked.uri) !== EVALUATION_COLLECTION) {
    return failed("invalid", DELETE_MESSAGES);
  }
  const { uri, subjectUris } = checked;

  const repo = didOf(uri);
  const rkey = rkeyOf(uri);
  if (!isDid(repo) || !isRkey(rkey)) {
    return failed("invalid", DELETE_MESSAGES);
  }

  let asOrg = false;
  try {
    const access = await authorizeWrite(repo, "editor");
    asOrg = access.asOrg;
    if (!access.ok) return failed(access.reason, DELETE_MESSAGES, asOrg);
    const { session } = access;
    if (!(await withinRateLimit(`write:evaluation:${session.did}`, EVALUATION_RATE_LIMIT))) {
      return failed("unavailable", DELETE_MESSAGES, asOrg);
    }

    await sdkDeleteEvaluation(
      await sdkContext(session),
      { evaluation: { uri } },
      writeTo(session, repo),
    );

    const expireTags = [
      tags.evaluations(repo),
      tags.feed(repo),
      ...[...new Set(subjectUris ?? [])].map((subject) => tags.context(subject)),
    ];
    const indexed = await waitAndExpire(async () => !(await evaluationIndexed(uri)), expireTags);
    await trackServerEvent("Delete evaluation", {
      props: { scope: asOrg ? "organization" : "personal" },
    });
    return { ok: true, indexed };
  } catch (err) {
    return failed(writeFailure(err, "evaluation delete"), DELETE_MESSAGES, asOrg);
  }
}
