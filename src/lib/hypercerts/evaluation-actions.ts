"use server";

// Delete an evaluation (`org.hypercerts.context.evaluation`) from the account's
// repository (personal PDS or organization via CGS) through `@hypercerts-org/sdk/context`.

import { l } from "@atproto/lex";
import { org } from "@hypercerts-org/lexicon";
import { deleteEvaluation as sdkDeleteEvaluation } from "@hypercerts-org/sdk/context";
import { trackServerEvent } from "@/lib/analytics";
import { atUri, parseInput } from "@/lib/hypercerts/action-input";
import { tags } from "@/lib/hypercerts/cache";
import { waitAndExpire } from "@/lib/hypercerts/index-refresh";
import { evaluationIndexed } from "@/lib/hypercerts/queries";
import { sdkContext, type WriteFailure, writeFailure, writeTo } from "@/lib/hypercerts/sdk";
import { collectionOf, didOf, rkeyOf } from "@/lib/hypercerts/views";
import { authorizeWrite } from "@/lib/hypercerts/write-access";
import { recordMessages, SIGN_IN_DOESNT_ALLOW } from "@/lib/hypercerts/write-messages";
import { isDid, isRkey } from "@/lib/validate";

const EVALUATION_COLLECTION = org.hypercerts.context.evaluation.$type;
const MAX_EVALUATION_SUBJECTS = 20;
const DELETE_MESSAGES = recordMessages("evaluation").delete;
const DELETE_INPUT = l.object({
  uri: atUri,
  subjectUris: l.optional(l.array(atUri, { maxLength: MAX_EVALUATION_SUBJECTS })),
});

type DeleteEvaluationFailure = {
  ok: false;
  reason: WriteFailure | "signed-out";
  message: string;
};

export type DeleteEvaluationResult = { ok: true; indexed: boolean } | DeleteEvaluationFailure;

function evaluationDeleteFailure(
  reason: WriteFailure | "signed-out",
  asOrg = false,
): DeleteEvaluationFailure {
  const message = reason === "forbidden" && !asOrg ? SIGN_IN_DOESNT_ALLOW : DELETE_MESSAGES[reason];
  return { ok: false, reason, message };
}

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
    return evaluationDeleteFailure("invalid");
  }
  const { uri, subjectUris } = checked;

  const repo = didOf(uri);
  const rkey = rkeyOf(uri);
  if (!isDid(repo) || !isRkey(rkey)) {
    return evaluationDeleteFailure("invalid");
  }

  let asOrg = false;
  try {
    const access = await authorizeWrite(repo, "editor");
    asOrg = access.asOrg;
    if (!access.ok) return evaluationDeleteFailure(access.reason, asOrg);
    const { session } = access;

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
    return evaluationDeleteFailure(writeFailure(err, "evaluation delete"), asOrg);
  }
}
