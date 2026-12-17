"use server";

// Follow and unfollow an account or a project, as the account the user acts
// as (their own, or an organization through CGS), written with the Hypercerts
// SDK: an account follow (app.certified.graph.follow) for an account's DID,
// an entity follow (app.certified.graph.entityFollow) for a project's URI.
// Each waits for the index to show the change, then expires the cached pages
// it changes, so the page the action returns with (and every page after)
// shows it.

import type { SDKContext, WriteOptions } from "@hypercerts-org/sdk";
import {
  followAccount,
  followEntity,
  unfollowAccount,
  unfollowEntity,
} from "@hypercerts-org/sdk/social";
import { trackServerEvent } from "@/lib/analytics";
import { tags } from "@/lib/hypercerts/cache";
import { getIndexedEntityFollow, getIndexedFollow } from "@/lib/hypercerts/queries";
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
import { collectionOf, didOf, type FollowRef } from "@/lib/hypercerts/views";
import { authorizeWrite } from "@/lib/hypercerts/write-access";
import { isAtUri, isDid } from "@/lib/validate";

type Action = "follow" | "unfollow";
type Kind = "account" | "project";

/**
 * `follow`: the follow record after the action (null after an unfollow).
 * `indexed`: the index showed the change before the action gave up waiting.
 */
export type FollowResult = { ok: true; follow: FollowRef; indexed: boolean } | ToggleFailed;
export type UnfollowResult = { ok: true; follow: null; indexed: boolean } | ToggleFailed;

/** What can be followed: an account by its DID, a project by its URI. */
function kindOf(subject: unknown): Kind | null {
  if (typeof subject !== "string") return null;
  if (isDid(subject)) return "account";
  if (isAtUri(subject) && collectionOf(subject) === "org.hypercerts.collection") return "project";
  return null;
}

type Repo = WriteOptions | undefined;

/** How each kind is followed, looked up, unfollowed and expired. */
const KINDS: Record<
  Kind,
  {
    indexed: (actor: string, subject: string) => Promise<FollowRef | null>;
    create: (context: SDKContext, subject: string, repo: Repo) => Promise<FollowRef>;
    remove: (context: SDKContext, uri: string, repo: Repo) => Promise<void>;
    /** The cache tags a follow of `subject` by `actor` changes. */
    expire: (actor: string, subject: string) => string[];
  }
> = {
  account: {
    indexed: getIndexedFollow,
    create: (context, did, repo) => followAccount(context, { subject: { did } }, repo),
    remove: (context, uri, repo) => unfollowAccount(context, { follow: { uri } }, repo),
    // Both accounts' follows (counts, lists, the button) and feeds.
    expire: (actor, did) => [actor, did].flatMap((d) => [tags.follows(d), tags.feed(d)]),
  },
  project: {
    indexed: getIndexedEntityFollow,
    create: (context, uri, repo) => followEntity(context, { subject: { uri } }, repo),
    remove: (context, uri, repo) => unfollowEntity(context, { follow: { uri } }, repo),
    // The follower's follows (the button) and feed; the project's followers.
    expire: (actor, uri) => [tags.follows(actor), tags.feed(actor), tags.project(uri)],
  },
};

/** What went wrong with following or unfollowing a `kind`, for the toast. */
function messages(kind: Kind): Record<Action, ToggleMessages> {
  return {
    follow: {
      "signed-out": `Your session has ended. Sign in again to follow ${kind}s.`,
      forbidden: "The group refused the follow. Check that you're still a member.",
      invalid: `This ${kind} can't be followed.`,
      unknown: "We couldn't confirm the follow. Reload to check.",
      unavailable: "The follow didn't go through. Please try again.",
    },
    unfollow: {
      "signed-out": `Your session has ended. Sign in again to unfollow ${kind}s.`,
      forbidden: "Only the group's admins and owners can undo a follow another member made.",
      invalid: "This follow couldn't be undone.",
      unknown: "We couldn't confirm the unfollow. Reload to check.",
      unavailable: "The unfollow didn't go through. Please try again.",
    },
  };
}

/** A follow's writer: what it follows is known once the request checks out. */
type Follower = Writer & { actor: string; subject: string; kind: Kind };

/** The session, and the explicit repository `repo`, when it may follow `subject`. */
async function follower(
  repo: unknown,
  subject: unknown,
  action: Action,
): Promise<Follower | ToggleFailed> {
  const kind = kindOf(subject);
  if (!kind || typeof repo !== "string" || !isDid(repo)) {
    return toggleFailure(messages("account")[action], "invalid");
  }
  const target = subject as string;
  // Not yourself, nor your own project.
  if (repo === (kind === "account" ? target : didOf(target))) {
    return toggleFailure(messages(kind)[action], "invalid");
  }
  const w = writer(await authorizeWrite(repo, "member"), repo, messages(kind)[action]);
  return "ok" in w ? w : { ...w, actor: repo, subject: target, kind };
}

/**
 * Follows `subject` as `repo`: an account's DID, or a project's URI. When the
 * index already shows a follow (made in another tab, say), returns that one
 * rather than writing a duplicate.
 */
export async function follow(input: { repo: string; subject: string }): Promise<FollowResult> {
  let w: Follower | ToggleFailed | undefined;
  try {
    w = await follower(input?.repo, input?.subject, "follow");
    if ("ok" in w) return w;
    const { session, actor, subject: target, kind, repo } = w;
    const how = KINDS[kind];
    const { record, indexed, created } = await addOnce({
      log: "[follow]",
      context: { actor, target },
      shown: () => how.indexed(actor, target),
      create: async () => {
        const made = await how.create(await sdkContext(session), target, repo);
        return { uri: made.uri, cid: made.cid };
      },
      isIndexed: async () => (await how.indexed(actor, target)) !== null,
      tags: () => how.expire(actor, target),
    });
    if (created) {
      await trackServerEvent("Follow", {
        props: { target: kind, scope: w.asOrganization ? "organization" : "personal" },
      });
    }
    return { ok: true, follow: record, indexed };
  } catch (err) {
    const kind = w && !("ok" in w) ? w.kind : "account";
    return toggleThrew(err, "follow", messages(kind).follow, w);
  }
}

/**
 * Unfollows `subject` as `repo`: deletes the follow records the browser knows
 * of (`uris`: one the index didn't show yet) and the one the index shows.
 * Safe to repeat.
 */
export async function unfollow(input: {
  repo: string;
  subject: string;
  uris: string[];
}): Promise<UnfollowResult> {
  let w: Follower | ToggleFailed | undefined;
  try {
    w = await follower(input?.repo, input?.subject, "unfollow");
    if ("ok" in w) return w;
    const { session, actor, subject: target, kind, repo } = w;
    const how = KINDS[kind];
    const known = Array.isArray(input.uris) ? input.uris : [];
    if (known.length > 5 || known.some((uri) => typeof uri !== "string")) {
      return toggleFailure(messages(kind).unfollow, "invalid", w.asOrganization);
    }
    const shown = async () => {
      const follow = await how.indexed(actor, target);
      return follow ? [follow.uri] : [];
    };
    const { removed, indexed } = await removeAll({
      log: "[unfollow]",
      context: { actor, target },
      known,
      shown,
      start: async () => {
        const context = await sdkContext(session);
        return async (uri) => {
          await how.remove(context, uri, repo);
        };
      },
      left: shown,
      tags: () => how.expire(actor, target),
    });
    if (removed.length > 0) {
      await trackServerEvent("Unfollow", {
        props: { target: kind, scope: w.asOrganization ? "organization" : "personal" },
      });
    }
    return { ok: true, follow: null, indexed };
  } catch (err) {
    const kind = w && !("ok" in w) ? w.kind : "account";
    return toggleThrew(err, "unfollow", messages(kind).unfollow, w);
  }
}
