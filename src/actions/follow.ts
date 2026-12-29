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
import type { AtUri, Did } from "@/lib/records/identifiers";
import { isAtUri, isDid } from "@/lib/records/validate";
import { tags } from "@/server/hypercerts/cache";
import { getIndexedEntityFollow, getIndexedFollow } from "@/server/hypercerts/queries";
import { type FollowRef, getCollectionFromUri, getDidFromUri } from "@/server/hypercerts/views";
import { did, knownUris, parseInput, text } from "@/server/hypercerts/write/action-input";
import { findIndexed } from "@/server/hypercerts/write/index-lookup";
import { waitAndExpire } from "@/server/hypercerts/write/index-refresh";
import { getSdkContext, getWriteFailure, getWriteOptions } from "@/server/hypercerts/write/sdk";
import { authorizeWrite } from "@/server/hypercerts/write/write-access";
import {
  type ActionFailed,
  type ActionFailure,
  buildFailure,
} from "@/server/hypercerts/write/write-messages";
import { trackServerEvent } from "@/server/telemetry/analytics";

type Action = "follow" | "unfollow";
type Kind = "account" | "project";

/**
 * `follow`: the follow record after the action (null after an unfollow).
 * `indexed`: the index showed the change before the action gave up waiting.
 */
export type FollowResult = { ok: true; follow: FollowRef; indexed: boolean } | ActionFailed;
export type UnfollowResult = { ok: true; follow: null; indexed: boolean } | ActionFailed;

const WRITER_INPUT = l.object({ repo: did, subject: text });

/** Following one subject as `actor`: how it is looked up, written, undone and expired. */
type FollowPlan = {
  kind: Kind;
  /** The account followed, or the one whose project it is. */
  owner: Did;
  getFollow: () => Promise<FollowRef | null>;
  create: (context: SDKContext, options?: WriteOptions) => Promise<FollowRef>;
  remove: (context: SDKContext, uri: AtUri, options?: WriteOptions) => Promise<void>;
  /** The cache tags a follow changes. */
  expired: string[];
};

/** How `actor` follows `subject`: an account by its DID, a project by its URI, nothing else. */
function getFollowPlan(actor: Did, subject: string): FollowPlan | null {
  if (isDid(subject)) {
    return {
      kind: "account",
      owner: subject,
      getFollow: () => getIndexedFollow(actor, subject),
      create: (context, options) => followAccount(context, { subject: { did: subject } }, options),
      remove: (context, uri, options) => unfollowAccount(context, { follow: { uri } }, options),
      // Both accounts' follows (counts, lists, the button) and feeds.
      expired: [actor, subject].flatMap((did) => [tags.follows(did), tags.feed(did)]),
    };
  }
  if (isAtUri(subject) && getCollectionFromUri(subject) === "org.hypercerts.collection") {
    return {
      kind: "project",
      owner: getDidFromUri(subject),
      getFollow: () => getIndexedEntityFollow(actor, subject),
      create: (context, options) => followEntity(context, { subject: { uri: subject } }, options),
      remove: (context, uri, options) => unfollowEntity(context, { follow: { uri } }, options),
      // The follower's follows (the button) and feed; the project's followers.
      expired: [tags.follows(actor), tags.feed(actor), tags.project(subject)],
    };
  }
  return null;
}

/**
 * What went wrong with following or unfollowing a `kind`, for the toast.
 * `forbidden` is what a group's refusal says: any member may follow, but only
 * admins and owners may delete a record another member made.
 */
function getFollowMessages(kind: Kind): Record<Action, Record<ActionFailure, string>> {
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
  const plan = checked && getFollowPlan(checked.repo, checked.subject);
  if (!checked || !plan) return buildFailure("invalid", getFollowMessages("account")[action]);
  const { repo: actor, subject: target } = checked;
  const problems = getFollowMessages(plan.kind)[action];
  // Not yourself, nor your own project.
  if (actor === plan.owner) return buildFailure("invalid", problems);
  return { ok: true as const, actor, target, plan, problems };
}

/**
 * Follows `subject` as `repo`: an account's DID, or a project's URI. When the
 * index already shows a follow (made in another tab, say), returns that one
 * rather than writing a duplicate.
 */
export async function follow(input: { repo: Did; subject: string }): Promise<FollowResult> {
  const request = parseRequest(input, "follow");
  if (!request.ok) return request;
  const { actor, target, plan, problems } = request;
  let asOrganization = false;
  try {
    const access = await authorizeWrite(actor, "member");
    asOrganization = access.asOrganization;
    if (!access.ok) return buildFailure(access.reason, problems, asOrganization);
    const { session } = access;
    const writeOptions = getWriteOptions(session, actor);
    const existing = await findIndexed(plan.getFollow, "[follow] index check failed", {
      actor,
      target,
    });
    if (existing.status === "unavailable")
      return buildFailure("unavailable", problems, asOrganization);
    if (existing.status === "found") return { ok: true, follow: existing.value, indexed: true };
    const context = await getSdkContext(session);
    const made = await plan.create(context, writeOptions);
    const indexed = await waitAndExpire(
      async () => (await plan.getFollow()) !== null,
      plan.expired,
    );
    await trackServerEvent("Follow", {
      props: { target: plan.kind, scope: asOrganization ? "organization" : "personal" },
    });
    return { ok: true, follow: { uri: made.uri, cid: made.cid }, indexed };
  } catch (err) {
    return buildFailure(getWriteFailure(err, "follow"), problems, asOrganization);
  }
}

/**
 * Unfollows `subject` as `repo`: deletes the follow records the browser knows
 * of (`uris`: one the index didn't show yet) and the one the index shows.
 * Safe to repeat.
 */
export async function unfollow(input: {
  repo: Did;
  subject: string;
  uris: AtUri[];
}): Promise<UnfollowResult> {
  const request = parseRequest(input, "unfollow");
  if (!request.ok) return request;
  const { actor, target, plan, problems } = request;
  let asOrganization = false;
  try {
    const access = await authorizeWrite(actor, "member");
    asOrganization = access.asOrganization;
    if (!access.ok) return buildFailure(access.reason, problems, asOrganization);
    const { session } = access;
    const writeOptions = getWriteOptions(session, actor);
    const known = parseInput(knownUris, input.uris);
    if (!known) return buildFailure("invalid", problems);
    const shown = await findIndexed(plan.getFollow, "[unfollow] index check failed", {
      actor,
      target,
    });
    if (shown.status === "unavailable" && known.length === 0) {
      // Without a known follow there is nothing to delete, and "done" would be untrue.
      return buildFailure("unavailable", problems, asOrganization);
    }
    const removed = [
      ...new Set([...known, ...(shown.status === "found" ? [shown.value.uri] : [])]),
    ];
    const context = await getSdkContext(session);
    // One at a time: each is its own write, and a failure stops the rest.
    for (const uri of removed) await plan.remove(context, uri, writeOptions);
    // Done once the index shows none of them (a follow made since, elsewhere, may remain).
    const indexed = await waitAndExpire(async () => {
      const left = await plan.getFollow();
      return left === null || !removed.includes(left.uri);
    }, plan.expired);
    if (removed.length > 0) {
      await trackServerEvent("Unfollow", {
        props: { target: plan.kind, scope: asOrganization ? "organization" : "personal" },
      });
    }
    return { ok: true, follow: null, indexed };
  } catch (err) {
    return buildFailure(getWriteFailure(err, "unfollow"), problems, asOrganization);
  }
}
