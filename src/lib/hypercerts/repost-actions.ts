"use server";

// Repost and undo repost for any AT Protocol record (activity, project, update,
// evaluation, measurement, attachment) as the account the user acts as
// (personal repo or organization via CGS), written with @hypercerts-org/sdk/social.

import { repost, unrepost } from "@hypercerts-org/sdk/social";
import { updateTag } from "next/cache";
import { getOAuthSession } from "@/lib/auth/dal";
import { isMember } from "@/lib/cgs";
import { tags } from "@/lib/hypercerts/cache";
import { waitForIndex } from "@/lib/hypercerts/index-wait";
import { getIndexedActorRepost } from "@/lib/hypercerts/queries";
import { sdkContext, type WriteFailure, writeFailure, writeTo } from "@/lib/hypercerts/sdk";
import { logError } from "@/lib/log";
import { isAtUri, isDid } from "@/lib/validate";

type RepostFailure = WriteFailure | "signed-out";
export type RepostFailed = { ok: false; reason: RepostFailure; message: string };
export type RepostResult = { ok: true; repostUri: string; indexed: boolean } | RepostFailed;
export type UnrepostResult = { ok: true; repostUri: null; indexed: boolean } | RepostFailed;

function messageFor(reason: RepostFailure, action: "repost" | "unrepost", asOrg: boolean): string {
  switch (reason) {
    case "signed-out":
      return action === "repost"
        ? "Your session has ended. Sign in again to repost records."
        : "Your session has ended. Sign in again to undo reposts.";
    case "forbidden":
      if (!asOrg) return "Your sign-in doesn't allow this. Sign out and sign in again.";
      return action === "repost"
        ? "The group refused the repost. Check that you're still a member."
        : "Only the group's admins and owners can undo a repost another member made.";
    case "invalid":
      return action === "repost"
        ? "This record can't be reposted right now."
        : "This repost couldn't be removed.";
    case "unknown":
      return action === "repost"
        ? "We couldn't confirm the repost. Reload to check."
        : "We couldn't confirm removing the repost. Reload to check.";
    case "unavailable":
      return action === "repost"
        ? "The repost didn't go through. Please try again."
        : "Removing the repost didn't go through. Please try again.";
  }
}

function fail(reason: RepostFailure, action: "repost" | "unrepost", asOrg = false): RepostFailed {
  return { ok: false, reason, message: messageFor(reason, action, asOrg) };
}

/** Reposts record `subject` (AT-URI) as `repo` (DID). Deduplicates against the index. */
export async function repostRecord(input: {
  repo: string;
  subject: string;
}): Promise<RepostResult> {
  if (
    typeof input?.repo !== "string" ||
    !isDid(input.repo) ||
    typeof input?.subject !== "string" ||
    !isAtUri(input.subject)
  ) {
    return fail("invalid", "repost");
  }
  const { repo, subject } = input;
  let asOrg = false;
  try {
    const session = await getOAuthSession();
    if (!session) return fail("signed-out", "repost");
    asOrg = repo !== session.did;
    if (!(await isMember(session, repo))) return fail("forbidden", "repost", asOrg);

    const existing = await getIndexedActorRepost(repo, subject).catch((err) => {
      logError("[repost] index check failed", err, { repo, subject });
      return null;
    });
    if (existing) return { ok: true, repostUri: existing.uri, indexed: true };

    const made = await repost(
      await sdkContext(session),
      { subject: { uri: subject } },
      writeTo(session, repo),
    );
    const indexed = await waitForIndex(
      async () => (await getIndexedActorRepost(repo, subject)) !== null,
    );
    updateTag(tags.reposts(subject));
    updateTag(tags.actorReposts(repo));
    return { ok: true, repostUri: made.uri, indexed };
  } catch (err) {
    return fail(writeFailure(err, "repost"), "repost", asOrg);
  }
}

/** Removes reposts for `subject` as `repo` (both known optimistic URIs and indexed repost). */
export async function unrepostRecord(input: {
  repo: string;
  subject: string;
  uris: string[];
}): Promise<UnrepostResult> {
  if (
    typeof input?.repo !== "string" ||
    !isDid(input.repo) ||
    typeof input?.subject !== "string" ||
    !isAtUri(input.subject)
  ) {
    return fail("invalid", "unrepost");
  }
  const { repo, subject } = input;
  const known = Array.isArray(input.uris) ? input.uris : [];
  if (known.length > 5 || known.some((uri) => typeof uri !== "string" || !isAtUri(uri))) {
    return fail("invalid", "unrepost");
  }

  let asOrg = false;
  try {
    const session = await getOAuthSession();
    if (!session) return fail("signed-out", "unrepost");
    asOrg = repo !== session.did;
    if (!(await isMember(session, repo))) return fail("forbidden", "unrepost", asOrg);

    const shown = await getIndexedActorRepost(repo, subject).catch((err) => {
      logError("[unrepost] index check failed", err, { repo, subject });
      return null;
    });
    const toRemove = [...new Set([...known, ...(shown ? [shown.uri] : [])])];
    const context = await sdkContext(session);
    const target = writeTo(session, repo);
    for (const uri of toRemove) {
      await unrepost(context, { repost: { uri } }, target);
    }

    const indexed = await waitForIndex(async () => {
      const left = await getIndexedActorRepost(repo, subject);
      return left === null || !toRemove.includes(left.uri);
    });
    updateTag(tags.reposts(subject));
    updateTag(tags.actorReposts(repo));
    return { ok: true, repostUri: null, indexed };
  } catch (err) {
    return fail(writeFailure(err, "unrepost"), "unrepost", asOrg);
  }
}
