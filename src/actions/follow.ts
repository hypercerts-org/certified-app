"use server";

// Follow and unfollow an account or a project, as the account the user acts
// as (their own, or an organization through CGS), written with the Hypercerts
// SDK: an account follow (app.certified.graph.follow) for an account's DID,
// an entity follow (app.certified.graph.entityFollow) for a project's URI.
// Each waits for the index to show the change, then expires the cached pages
// it changes, so the page the action returns with (and every page after)
// shows it.

import { l } from "@atproto/lex";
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
import {
  type ActionFailed,
  type ActionFailure,
  failed,
} from "@/server/hypercerts/write/write-messages";
import { trackServerEvent } from "@/server/telemetry/analytics";
import { logError } from "@/server/telemetry/log";
import { withinRateLimit } from "@/server/valkey";

type Action = "follow" | "unfollow";
type Kind = "account" | "project";
const FOLLOW_RATE_LIMIT = 60;

/**
 * `follow`: the follow record after the action (null after an unfollow).
 * `indexed`: the index showed the change before the action gave up waiting.
 */
export type FollowResult = { ok: true; follow: FollowRef; indexed: boolean } | ActionFailed;
export type UnfollowResult = { ok: true; follow: null; indexed: boolean } | ActionFailed;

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

/**
 * What went wrong with following or unfollowing a `kind`, for the toast.
 * `forbidden` is what a group's refusal says: any member may follow, but only
 * admins and owners may delete a record another member made.
 */
function messages(kind: Kind): Record<Action, Record<ActionFailure, string>> {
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

/** Who follows what, and what to say when it goes wrong; or why it can't be followed. */
function parseRequest(input: unknown, action: Action) {
  const checked = parseInput(WRITER_INPUT, input);
  const kind = checked && kindOf(checked.subject);
  if (!checked || !kind) return failed("invalid", messages("account")[action]);
  const { repo: actor, subject: target } = checked;
  const problems = messages(kind)[action];
  // Not yourself, nor your own project.
  if (actor === (kind === "account" ? target : didOf(target))) return failed("invalid", problems);
  return { ok: true as const, actor, target, kind, problems };
}

/**
 * Follows `subject` as `repo`: an account's DID, or a project's URI. When the
 * index already shows a follow (made in another tab, say), returns that one
 * rather than writing a duplicate.
 */
export async function follow(input: { repo: string; subject: string }): Promise<FollowResult> {
  const request = parseRequest(input, "follow");
  if (!request.ok) return request;
  const { actor, target, kind, problems } = request;
  const how = KINDS[kind];
  let asOrg = false;
  try {
    const access = await authorizeWrite(actor, "member");
    asOrg = access.asOrg;
    if (!access.ok) return failed(access.reason, problems, asOrg);
    const { session } = access;
    if (!(await withinRateLimit(`write:follow:${session.did}`, FOLLOW_RATE_LIMIT))) {
      return failed("unavailable", problems, asOrg);
    }
    const repo = writeTo(session, actor);
    let existing: FollowRef | null;
    try {
      existing = await how.indexed(actor, target);
    } catch (err) {
      logError("[follow] index check failed", err, { actor, target });
      return failed("unavailable", problems, asOrg);
    }
    if (existing) return { ok: true, follow: existing, indexed: true };
    const made = await how.create(await sdkContext(session), target, repo);
    const indexed = await waitAndExpire(
      async () => (await how.indexed(actor, target)) !== null,
      how.expire(actor, target),
    );
    await trackServerEvent("Follow", {
      props: { target: kind, scope: asOrg ? "organization" : "personal" },
    });
    return { ok: true, follow: { uri: made.uri, cid: made.cid }, indexed };
  } catch (err) {
    return failed(writeFailure(err, "follow"), problems, asOrg);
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
  const request = parseRequest(input, "unfollow");
  if (!request.ok) return request;
  const { actor, target, kind, problems } = request;
  const how = KINDS[kind];
  let asOrg = false;
  try {
    const access = await authorizeWrite(actor, "member");
    asOrg = access.asOrg;
    if (!access.ok) return failed(access.reason, problems, asOrg);
    const { session } = access;
    const repo = writeTo(session, actor);
    const known = Array.isArray(input.uris) ? input.uris : [];
    if (!parseInput(knownUris, known)) {
      return failed("invalid", problems);
    }
    if (!(await withinRateLimit(`write:follow:${session.did}`, FOLLOW_RATE_LIMIT))) {
      return failed("unavailable", problems, asOrg);
    }
    let shown: FollowRef | null = null;
    try {
      shown = await how.indexed(actor, target);
    } catch (err) {
      logError("[unfollow] index check failed", err, { actor, target });
      // Without a known follow there is nothing to delete, and "done" would be untrue.
      if (known.length === 0) return failed("unavailable", problems, asOrg);
    }
    const removed = [...new Set([...known, ...(shown ? [shown.uri] : [])])];
    const context = await sdkContext(session);
    // One at a time: each is its own write, and a failure stops the rest.
    for (const uri of removed) await how.remove(context, uri, repo);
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
        props: { target: kind, scope: asOrg ? "organization" : "personal" },
      });
    }
    return { ok: true, follow: null, indexed };
  } catch (err) {
    return failed(writeFailure(err, "unfollow"), problems, asOrg);
  }
}
