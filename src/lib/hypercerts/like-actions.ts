"use server";

// Like and unlike any AT Protocol record (activity, project, update,
// evaluation, measurement, attachment) as the account the user acts as
// (personal repo or organization via CGS), written with @hypercerts-org/sdk/social.

import { l } from "@atproto/lex";
import { like, unlike } from "@hypercerts-org/sdk/social";
import { atUri, did, parseInput } from "@/lib/hypercerts/action-input";
import { tags } from "@/lib/hypercerts/cache";
import { waitAndExpire } from "@/lib/hypercerts/index-refresh";
import { getIndexedActorLike } from "@/lib/hypercerts/queries";
import { sdkContext, type WriteFailure, writeFailure, writeTo } from "@/lib/hypercerts/sdk";
import { authorizeWrite } from "@/lib/hypercerts/write-access";
import { SIGN_IN_DOESNT_ALLOW } from "@/lib/hypercerts/write-messages";
import { logError } from "@/lib/log";
import { isAtUri } from "@/lib/validate";

type LikeFailure = WriteFailure | "signed-out";
type Action = "like" | "unlike";
export type LikeFailed = { ok: false; reason: LikeFailure; message: string };
export type LikeResult = { ok: true; likeUri: string; indexed: boolean } | LikeFailed;
export type UnlikeResult = { ok: true; likeUri: null; indexed: boolean } | LikeFailed;

const LIKE_INPUT = l.object({ repo: did, subject: atUri });

/** `forbidden`: what a group's refusal says; refused for a personal account, the sign-in is at fault. */
const MESSAGES: Record<Action, Record<LikeFailure, string>> = {
  like: {
    "signed-out": "Your session has ended. Sign in again to like records.",
    forbidden: "The group refused the like. Check that you're still a member.",
    invalid: "This record can't be liked right now.",
    unknown: "We couldn't confirm the like. Reload to check.",
    unavailable: "The like didn't go through. Please try again.",
  },
  unlike: {
    "signed-out": "Your session has ended. Sign in again to unlike records.",
    forbidden: "Only the group's admins and owners can undo a like another member made.",
    invalid: "This like couldn't be removed.",
    unknown: "We couldn't confirm removing the like. Reload to check.",
    unavailable: "Removing the like didn't go through. Please try again.",
  },
};

function fail(reason: LikeFailure, action: Action, asOrg = false): LikeFailed {
  const message =
    reason === "forbidden" && !asOrg ? SIGN_IN_DOESNT_ALLOW : MESSAGES[action][reason];
  return { ok: false, reason, message };
}

/** Likes record `subject` (AT-URI) as `repo` (DID). Deduplicates against the index. */
export async function likeRecord(input: { repo: string; subject: string }): Promise<LikeResult> {
  const checked = parseInput(LIKE_INPUT, input);
  if (!checked) return fail("invalid", "like");
  const { repo, subject } = checked;
  let asOrg = false;
  try {
    const access = await authorizeWrite(repo, "member");
    asOrg = access.asOrg;
    if (!access.ok) return fail(access.reason, "like", asOrg);
    const { session } = access;

    const existing = await getIndexedActorLike(repo, subject).catch((err) => {
      logError("[like] index check failed", err, { repo, subject });
      return null;
    });
    if (existing) return { ok: true, likeUri: existing.uri, indexed: true };

    const made = await like(
      await sdkContext(session),
      { subject: { uri: subject } },
      writeTo(session, repo),
    );
    const indexed = await waitAndExpire(
      async () => (await getIndexedActorLike(repo, subject)) !== null,
      [tags.likes(subject), tags.actorLikes(repo)],
    );
    return { ok: true, likeUri: made.uri, indexed };
  } catch (err) {
    return fail(writeFailure(err, "like"), "like", asOrg);
  }
}

/** Removes likes for `subject` as `repo` (both known optimistic URIs and indexed like). */
export async function unlikeRecord(input: {
  repo: string;
  subject: string;
  uris: string[];
}): Promise<UnlikeResult> {
  const checked = parseInput(LIKE_INPUT, input);
  if (!checked) return fail("invalid", "unlike");
  const { repo, subject } = checked;
  const known = Array.isArray(input.uris) ? input.uris : [];
  if (known.length > 5 || known.some((uri) => typeof uri !== "string" || !isAtUri(uri))) {
    return fail("invalid", "unlike");
  }

  let asOrg = false;
  try {
    const access = await authorizeWrite(repo, "member");
    asOrg = access.asOrg;
    if (!access.ok) return fail(access.reason, "unlike", asOrg);
    const { session } = access;

    const shown = await getIndexedActorLike(repo, subject).catch((err) => {
      logError("[unlike] index check failed", err, { repo, subject });
      return null;
    });
    const toRemove = [...new Set([...known, ...(shown ? [shown.uri] : [])])];
    const context = await sdkContext(session);
    const target = writeTo(session, repo);
    for (const uri of toRemove) {
      await unlike(context, { like: { uri } }, target);
    }

    const indexed = await waitAndExpire(async () => {
      const left = await getIndexedActorLike(repo, subject);
      return left === null || !toRemove.includes(left.uri);
    }, [tags.likes(subject), tags.actorLikes(repo)]);
    return { ok: true, likeUri: null, indexed };
  } catch (err) {
    return fail(writeFailure(err, "unlike"), "unlike", asOrg);
  }
}
