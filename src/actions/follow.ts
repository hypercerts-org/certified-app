"use server";

// Follow and unfollow an account or a project, as the account the user acts
// as (their own, or an organization through CGS), written with the Hypercerts
// SDK: an account follow (app.certified.graph.follow) for an account's DID,
// an entity follow (app.certified.graph.entityFollow) for a project's URI.
// Each waits for the index to show the change, then expires the cached pages
// it changes, so the page the action returns with (and every page after)
// shows it.

import { l } from "@atproto/lex";
import type { OAuthSession } from "@atproto/oauth-client-node";
import type { SDKContext, WriteOptions } from "@hypercerts-org/sdk";
import {
  followAccount,
  followEntity,
  unfollowAccount,
  unfollowEntity,
} from "@hypercerts-org/sdk/social";
import { isAtUri, isDid } from "@/lib/records/validate";
import { tags } from "@/server/hypercerts/cache";
import { getIndexedEntityFollow, getIndexedFollow } from "@/server/hypercerts/queries";
import { collectionOf, didOf, type FollowRef } from "@/server/hypercerts/views";
import { did, knownUris, parseInput, text } from "@/server/hypercerts/write/action-input";
import { waitAndExpire } from "@/server/hypercerts/write/index-refresh";
import { sdkContext, writeFailure, writeTo } from "@/server/hypercerts/write/sdk";
import { authorizeWrite } from "@/server/hypercerts/write/write-access";
import { SIGN_IN_DOESNT_ALLOW } from "@/server/hypercerts/write/write-messages";
import { trackServerEvent } from "@/server/telemetry/analytics";
import { logError } from "@/server/telemetry/log";

type FollowFailure = "signed-out" | "forbidden" | "invalid" | "unknown" | "unavailable";
type Action = "follow" | "unfollow";
type Kind = "account" | "project";

export type FollowFailed = { ok: false; reason: FollowFailure; message: string };
/**
 * `follow`: the follow record after the action (null after an unfollow).
 * `indexed`: the index showed the change before the action gave up waiting.
 */
export type FollowResult = { ok: true; follow: FollowRef; indexed: boolean } | FollowFailed;
export type UnfollowResult = { ok: true; follow: null; indexed: boolean } | FollowFailed;

/** What can be followed: an account by its DID, a project by its URI. */
function kindOf(subject: string): Kind | null {
  if (isDid(subject)) return "account";
  if (isAtUri(subject) && collectionOf(subject) === "org.hypercerts.collection") return "project";
  return null;
}

type Repo = WriteOptions | undefined;

const WRITER_INPUT = l.object({ repo: did, subject: text });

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
function messages(kind: Kind): Record<Action, Record<FollowFailure, string>> {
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

/**
 * `asOrganization`: the write went through CGS, where any member may follow,
 * but only admins and owners may delete a record another member made; refused
 * for a personal account, the sign-in is at fault.
 */
function message(reason: FollowFailure, action: Action, kind: Kind, asOrganization: boolean) {
  if (reason === "forbidden" && !asOrganization) return SIGN_IN_DOESNT_ALLOW;
  return messages(kind)[action][reason];
}

/** Who writes, and how: known once the request checks out. */
type Writer = {
  session: OAuthSession;
  actor: string;
  subject: string;
  kind: Kind;
  repo: Repo;
  asOrganization: boolean;
};

const failure = (reason: FollowFailure, action: Action, w?: Partial<Writer>): FollowFailed => ({
  ok: false,
  reason,
  message: message(reason, action, w?.kind ?? "account", w?.asOrganization ?? false),
});

/** The session, and the explicit repository `repo`, when it may follow `subject`. */
async function writer(
  repo: unknown,
  subject: unknown,
  action: Action,
): Promise<Writer | FollowFailed> {
  const checked = parseInput(WRITER_INPUT, { repo, subject });
  const kind = checked && kindOf(checked.subject);
  if (!checked || !kind) return failure("invalid", action);
  const { repo: actor, subject: target } = checked;
  // Not yourself, nor your own project.
  if (actor === (kind === "account" ? target : didOf(target))) {
    return failure("invalid", action, { kind });
  }
  const access = await authorizeWrite(actor, "member");
  const asOrganization = access.asOrg;
  if (!access.ok) return failure(access.reason, action, { kind, asOrganization });
  const { session } = access;
  return {
    session,
    actor,
    subject: target,
    kind,
    repo: writeTo(session, actor),
    asOrganization,
  };
}

/**
 * Follows `subject` as `repo`: an account's DID, or a project's URI. When the
 * index already shows a follow (made in another tab, say), returns that one
 * rather than writing a duplicate.
 */
export async function follow(input: { repo: string; subject: string }): Promise<FollowResult> {
  let w: Writer | FollowFailed | undefined;
  try {
    w = await writer(input?.repo, input?.subject, "follow");
    if ("ok" in w) return w;
    const { actor, subject: target } = w;
    const how = KINDS[w.kind];
    const existing = await how.indexed(actor, target).catch((err) => {
      logError("[follow] index check failed", err, { actor, target });
      return null;
    });
    if (existing) return { ok: true, follow: existing, indexed: true };
    const made = await how.create(await sdkContext(w.session), target, w.repo);
    const indexed = await waitAndExpire(
      async () => (await how.indexed(actor, target)) !== null,
      how.expire(actor, target),
    );
    await trackServerEvent("Follow", {
      props: { target: w.kind, scope: w.asOrganization ? "organization" : "personal" },
    });
    return { ok: true, follow: { uri: made.uri, cid: made.cid }, indexed };
  } catch (err) {
    return failure(writeFailure(err, "follow"), "follow", w && !("ok" in w) ? w : undefined);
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
  let w: Writer | FollowFailed | undefined;
  try {
    w = await writer(input?.repo, input?.subject, "unfollow");
    if ("ok" in w) return w;
    const { actor, subject: target } = w;
    const how = KINDS[w.kind];
    const known = Array.isArray(input.uris) ? input.uris : [];
    if (!parseInput(knownUris, known)) {
      return failure("invalid", "unfollow", w);
    }
    const shown = await how.indexed(actor, target).catch((err) => {
      logError("[unfollow] index check failed", err, { actor, target });
      return null;
    });
    const removed = [...new Set([...known, ...(shown ? [shown.uri] : [])])];
    const context = await sdkContext(w.session);
    // One at a time: each is its own write, and a failure stops the rest.
    for (const uri of removed) await how.remove(context, uri, w.repo);
    // Done once the index shows none of them (a follow made since, elsewhere, may remain).
    const indexed = await waitAndExpire(
      async () => {
        const left = await how.indexed(actor, target);
        return left === null || !removed.includes(left.uri);
      },
      how.expire(actor, target),
    );
    if (removed.length > 0) {
      await trackServerEvent("Unfollow", {
        props: { target: w.kind, scope: w.asOrganization ? "organization" : "personal" },
      });
    }
    return { ok: true, follow: null, indexed };
  } catch (err) {
    return failure(writeFailure(err, "unfollow"), "unfollow", w && !("ok" in w) ? w : undefined);
  }
}
