"use server";

// Like or repost any AT Protocol record (activity, project, update,
// evaluation, measurement, attachment), and undo it, as the account the user
// acts as (personal repo or organization via CGS), written with
// @hypercerts-org/sdk/social.

import { l } from "@atproto/lex";
import { like, repost, unlike, unrepost } from "@hypercerts-org/sdk/social";
import { trackServerEvent } from "@/lib/analytics";
import { atUri, did, parseInput } from "@/lib/hypercerts/action-input";
import { tags } from "@/lib/hypercerts/cache";
import { getIndexedActorReaction } from "@/lib/hypercerts/queries";
import { sdkContext } from "@/lib/hypercerts/sdk";
import {
  addOnce,
  removeAll,
  type ToggleFailed,
  type ToggleMessages,
  toggleFailure,
  toggleThrew,
  type Writer,
  writer,
} from "@/lib/hypercerts/toggle";
import { authorizeWrite } from "@/lib/hypercerts/write-access";
import { isReactionKind, type ReactionKind } from "@/lib/reactions";
import { isAtUri } from "@/lib/validate";

type Step = "add" | "remove";
export type AddReactionResult = { ok: true; uri: string; indexed: boolean } | ToggleFailed;
export type RemoveReactionResult = { ok: true; uri: null; indexed: boolean } | ToggleFailed;

const REACTION_INPUT = l.object({ repo: did, subject: atUri });

/** `forbidden`: what a group's refusal says; refused for a personal account, the sign-in is at fault. */
const MESSAGES: Record<ReactionKind, Record<Step, ToggleMessages>> = {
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

/** The cache tags a `kind` reaction by `repo` on `subject` changes. */
function reactionTags(kind: ReactionKind, repo: string, subject: string) {
  return kind === "like"
    ? [tags.likes(subject), tags.actorLikes(repo)]
    : [tags.reposts(subject), tags.actorReposts(repo)];
}

/** The account's `kind` reaction on `subject` in the index, as URIs. */
async function shownUris(kind: ReactionKind, repo: string, subject: string) {
  const shown = await getIndexedActorReaction(repo, subject, kind);
  return shown ? [shown.uri] : [];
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
  if (!kind) return toggleFailure(MESSAGES.like.add, "invalid");
  const messages = MESSAGES[kind].add;
  const checked = parseInput(REACTION_INPUT, input);
  if (!checked) return toggleFailure(messages, "invalid");
  const { repo, subject } = checked;
  let w: Writer | ToggleFailed | undefined;
  try {
    w = writer(await authorizeWrite(repo, "member"), repo, messages);
    if ("ok" in w) return w;
    const { session, repo: target } = w;
    const make = kind === "like" ? like : repost;
    const { record, indexed, created } = await addOnce({
      log: `[${kind}]`,
      context: { repo, subject },
      shown: () => getIndexedActorReaction(repo, subject, kind),
      create: async () => make(await sdkContext(session), { subject: { uri: subject } }, target),
      isIndexed: async () => (await getIndexedActorReaction(repo, subject, kind)) !== null,
      tags: () => reactionTags(kind, repo, subject),
    });
    if (created) {
      await trackServerEvent("React", {
        props: { kind, scope: w.asOrganization ? "organization" : "personal" },
      });
    }
    return { ok: true, uri: record.uri, indexed };
  } catch (err) {
    return toggleThrew(err, kind, messages, w);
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
  if (!kind) return toggleFailure(MESSAGES.like.remove, "invalid");
  const messages = MESSAGES[kind].remove;
  const checked = parseInput(REACTION_INPUT, input);
  if (!checked) return toggleFailure(messages, "invalid");
  const { repo, subject } = checked;
  const known = Array.isArray(input.uris) ? input.uris : [];
  if (known.length > 5 || known.some((uri) => typeof uri !== "string" || !isAtUri(uri))) {
    return toggleFailure(messages, "invalid");
  }

  let w: Writer | ToggleFailed | undefined;
  try {
    w = writer(await authorizeWrite(repo, "member"), repo, messages);
    if ("ok" in w) return w;
    const { session, repo: target } = w;
    const { removed, indexed } = await removeAll({
      log: `[${kind}]`,
      context: { repo, subject },
      known,
      shown: () => shownUris(kind, repo, subject),
      start: async () => {
        const context = await sdkContext(session);
        return async (uri) => {
          if (kind === "like") await unlike(context, { like: { uri } }, target);
          else await unrepost(context, { repost: { uri } }, target);
        };
      },
      left: () => shownUris(kind, repo, subject),
      tags: () => reactionTags(kind, repo, subject),
    });
    if (removed.length > 0) {
      await trackServerEvent("Remove reaction", {
        props: { kind, scope: w.asOrganization ? "organization" : "personal" },
      });
    }
    return { ok: true, uri: null, indexed };
  } catch (err) {
    return toggleThrew(err, kind === "like" ? "unlike" : "unrepost", messages, w);
  }
}
