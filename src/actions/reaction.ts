"use server";

// Like or repost any AT Protocol record (activity, project, update,
// evaluation, measurement, attachment), and undo it, as the account the user
// acts as (personal repo or organization via CGS), written with
// @hypercerts-org/sdk/social.

import { l } from "@atproto/lex";
import { like, repost, unlike, unrepost } from "@hypercerts-org/sdk/social";
import { isReactionKind, type ReactionKind } from "@/lib/records/reactions";
import { isAtUri } from "@/lib/records/validate";
import { tags } from "@/server/hypercerts/cache";
import { getIndexedActorReaction } from "@/server/hypercerts/queries";
import { atUri, did, parseInput } from "@/server/hypercerts/write/action-input";
import { waitAndExpire } from "@/server/hypercerts/write/index-refresh";
import {
  sdkContext,
  type WriteFailure,
  writeFailure,
  writeTo,
} from "@/server/hypercerts/write/sdk";
import { authorizeWrite } from "@/server/hypercerts/write/write-access";
import { SIGN_IN_DOESNT_ALLOW } from "@/server/hypercerts/write/write-messages";
import { trackServerEvent } from "@/server/telemetry/analytics";
import { logError } from "@/server/telemetry/log";

type ReactionFailure = WriteFailure | "signed-out";
type Step = "add" | "remove";
export type ReactionFailed = { ok: false; reason: ReactionFailure; message: string };
export type AddReactionResult = { ok: true; uri: string; indexed: boolean } | ReactionFailed;
export type RemoveReactionResult = { ok: true; uri: null; indexed: boolean } | ReactionFailed;

const REACTION_INPUT = l.object({ repo: did, subject: atUri });

/** `forbidden`: what a group's refusal says; refused for a personal account, the sign-in is at fault. */
const MESSAGES: Record<ReactionKind, Record<Step, Record<ReactionFailure, string>>> = {
  like: {
    add: {
      "signed-out": "Your session has ended. Sign in again to like records.",
      forbidden: "The group refused the like. Check that you're still a member.",
      invalid: "This record can't be liked right now.",
      unknown: "We couldn't confirm the like. Reload to check.",
      unavailable: "The like didn't go through. Please try again.",
    },
    remove: {
      "signed-out": "Your session has ended. Sign in again to unlike records.",
      forbidden: "Only the group's admins and owners can undo a like another member made.",
      invalid: "This like couldn't be removed.",
      unknown: "We couldn't confirm removing the like. Reload to check.",
      unavailable: "Removing the like didn't go through. Please try again.",
    },
  },
  repost: {
    add: {
      "signed-out": "Your session has ended. Sign in again to repost records.",
      forbidden: "The group refused the repost. Check that you're still a member.",
      invalid: "This record can't be reposted right now.",
      unknown: "We couldn't confirm the repost. Reload to check.",
      unavailable: "The repost didn't go through. Please try again.",
    },
    remove: {
      "signed-out": "Your session has ended. Sign in again to undo reposts.",
      forbidden: "Only the group's admins and owners can undo a repost another member made.",
      invalid: "This repost couldn't be removed.",
      unknown: "We couldn't confirm removing the repost. Reload to check.",
      unavailable: "Removing the repost didn't go through. Please try again.",
    },
  },
};

function fail(reason: ReactionFailure, kind: ReactionKind, step: Step, asOrg = false) {
  const message =
    reason === "forbidden" && !asOrg ? SIGN_IN_DOESNT_ALLOW : MESSAGES[kind][step][reason];
  return { ok: false as const, reason, message };
}

/** The cache tags a `kind` reaction by `repo` on `subject` changes. */
function reactionTags(kind: ReactionKind, repo: string, subject: string) {
  return kind === "like"
    ? [tags.likes(subject), tags.actorLikes(repo)]
    : [tags.reposts(subject), tags.actorReposts(repo)];
}

/** The account's `kind` reaction on `subject` in the index, or null when the check fails. */
function indexed(kind: ReactionKind, repo: string, subject: string) {
  return getIndexedActorReaction(repo, subject, kind).catch((err) => {
    logError(`[${kind}] index check failed`, err, { repo, subject });
    return null;
  });
}

/**
 * Likes or reposts record `subject` (AT-URI) as `repo` (DID). Returns the
 * one the index already has rather than making a second.
 */
export async function addReaction(input: {
  kind: ReactionKind;
  repo: string;
  subject: string;
}): Promise<AddReactionResult> {
  const kind = isReactionKind(input?.kind) ? input.kind : null;
  if (!kind) return fail("invalid", "like", "add");
  const checked = parseInput(REACTION_INPUT, input);
  if (!checked) return fail("invalid", kind, "add");
  const { repo, subject } = checked;
  let asOrg = false;
  try {
    const access = await authorizeWrite(repo, "member");
    asOrg = access.asOrg;
    if (!access.ok) return fail(access.reason, kind, "add", asOrg);
    const { session } = access;

    const existing = await indexed(kind, repo, subject);
    if (existing) return { ok: true, uri: existing.uri, indexed: true };

    const make = kind === "like" ? like : repost;
    const made = await make(
      await sdkContext(session),
      { subject: { uri: subject } },
      writeTo(session, repo),
    );
    const done = await waitAndExpire(
      async () => (await getIndexedActorReaction(repo, subject, kind)) !== null,
      reactionTags(kind, repo, subject),
    );
    await trackServerEvent("React", {
      props: { kind, scope: asOrg ? "organization" : "personal" },
    });
    return { ok: true, uri: made.uri, indexed: done };
  } catch (err) {
    return fail(writeFailure(err, kind), kind, "add", asOrg);
  }
}

/**
 * Undoes `repo`'s like or repost of `subject`: the `uris` the browser knows
 * (at most 5) and the one the index has.
 */
export async function removeReaction(input: {
  kind: ReactionKind;
  repo: string;
  subject: string;
  uris: string[];
}): Promise<RemoveReactionResult> {
  const kind = isReactionKind(input?.kind) ? input.kind : null;
  if (!kind) return fail("invalid", "like", "remove");
  const checked = parseInput(REACTION_INPUT, input);
  if (!checked) return fail("invalid", kind, "remove");
  const { repo, subject } = checked;
  const known = Array.isArray(input.uris) ? input.uris : [];
  if (known.length > 5 || known.some((uri) => typeof uri !== "string" || !isAtUri(uri))) {
    return fail("invalid", kind, "remove");
  }

  let asOrg = false;
  try {
    const access = await authorizeWrite(repo, "member");
    asOrg = access.asOrg;
    if (!access.ok) return fail(access.reason, kind, "remove", asOrg);
    const { session } = access;

    const shown = await indexed(kind, repo, subject);
    const toRemove = [...new Set([...known, ...(shown ? [shown.uri] : [])])];
    const context = await sdkContext(session);
    const target = writeTo(session, repo);
    for (const uri of toRemove) {
      if (kind === "like") await unlike(context, { like: { uri } }, target);
      else await unrepost(context, { repost: { uri } }, target);
    }

    const done = await waitAndExpire(
      async () => {
        const left = await getIndexedActorReaction(repo, subject, kind);
        return left === null || !toRemove.includes(left.uri);
      },
      reactionTags(kind, repo, subject),
    );
    if (toRemove.length > 0) {
      await trackServerEvent("Remove reaction", {
        props: { kind, scope: asOrg ? "organization" : "personal" },
      });
    }
    return { ok: true, uri: null, indexed: done };
  } catch (err) {
    return fail(writeFailure(err, kind === "like" ? "unlike" : "unrepost"), kind, "remove", asOrg);
  }
}
