// What the toggle actions (follow, like and repost, endorse) share: who may
// write, what a failure tells the user, and the sequence of a toggle: check the
// index, write the record or undo every copy of it, then wait for the index to
// show the change and expire the cached pages it changes.
import "server-only";

import type { OAuthSession } from "@atproto/oauth-client-node";
import type { WriteOptions } from "@hypercerts-org/sdk";
import { waitAndExpire } from "@/lib/hypercerts/index-refresh";
import { type WriteFailure, writeFailure, writeTo } from "@/lib/hypercerts/sdk";
import type { WriteAccess } from "@/lib/hypercerts/write-access";
import { SIGN_IN_DOESNT_ALLOW } from "@/lib/hypercerts/write-messages";
import { logError } from "@/lib/log";

export type ToggleFailure = WriteFailure | "signed-out";
export type ToggleFailed = { ok: false; reason: ToggleFailure; message: string };
/** What a failed toggle tells the user, by why it failed. */
export type ToggleMessages = Record<ToggleFailure, string>;

/**
 * A failed toggle, with its message from `messages`. `asOrganization`: the
 * write went through CGS, where any member may add, but only admins and owners
 * may delete a record another member made; refused for a personal account, the
 * sign-in is at fault.
 */
export function toggleFailure(
  messages: ToggleMessages,
  reason: ToggleFailure,
  asOrganization = false,
): ToggleFailed {
  const message =
    reason === "forbidden" && !asOrganization ? SIGN_IN_DOESNT_ALLOW : messages[reason];
  return { ok: false, reason, message };
}

/**
 * A toggle whose write threw, with its message from `messages`. `what` names
 * the write in the log; `w`: who wrote, once known.
 */
export function toggleThrew(
  err: unknown,
  what: string,
  messages: ToggleMessages,
  w: Writer | ToggleFailed | undefined,
): ToggleFailed {
  const asOrganization = w && !("ok" in w) && w.asOrganization;
  return toggleFailure(messages, writeFailure(err, what), asOrganization);
}

/** Who writes, and how: known once the request checks out. */
export type Writer = {
  session: OAuthSession;
  repo: WriteOptions | undefined;
  asOrganization: boolean;
};

/**
 * The session, and where its writes to `repo` go, when `access` (from
 * `authorizeWrite(repo, "member")`) lets it write there.
 */
export function writer(
  access: WriteAccess,
  repo: string,
  messages: ToggleMessages,
): Writer | ToggleFailed {
  if (!access.ok) return toggleFailure(messages, access.reason, access.asOrg);
  const { session } = access;
  return { session, repo: writeTo(session, repo), asOrganization: access.asOrg };
}

/** The index check before a toggle: `log` and `context` say which, when it fails. */
type IndexCheck<T> = { log: string; context: Record<string, unknown>; shown: () => Promise<T> };

function checkIndex<T>({ log, context, shown }: IndexCheck<T>, fallback: T): Promise<T> {
  return shown().catch((err) => {
    logError(`${log} index check failed`, err, context);
    return fallback;
  });
}

/**
 * Writes a record unless the index already shows one (made in another tab,
 * say), then waits until `isIndexed` and expires `tags` (read after the write).
 * `created`: false when the index already had one.
 */
export async function addOnce<R>(
  o: IndexCheck<R | null> & {
    create: () => Promise<R>;
    isIndexed: (made: R) => Promise<boolean>;
    tags: () => Iterable<string>;
  },
): Promise<{ record: R; indexed: boolean; created: boolean }> {
  const existing = await checkIndex(o, null);
  if (existing) return { record: existing, indexed: true, created: false };
  const made = await o.create();
  const indexed = await waitAndExpire(() => o.isIndexed(made), o.tags());
  return { record: made, indexed, created: true };
}

/**
 * Deletes the records the browser knows of (`known`: one the index didn't show
 * yet) and those the index shows (`shown`, as URIs), with the deleter `start`
 * returns. Then waits until `left` (the URIs the index shows) has none of them
 * and expires `tags` (read after the deletes). A delete that returns a failure
 * (`Stop`, named by the caller) stops the rest, and the sequence returns it.
 */
export async function removeAll<Stop extends ToggleFailed = never>(
  o: IndexCheck<string[]> & {
    known: string[];
    start: () => Promise<(uri: string) => Promise<NoInfer<Stop> | undefined>>;
    left: () => Promise<string[]>;
    tags: () => Iterable<string>;
  },
): Promise<{ removed: string[]; indexed: boolean } | Stop> {
  const shown = await checkIndex(o, []);
  const removed = [...new Set([...o.known, ...shown])];
  const remove = await o.start();
  // One at a time: each is its own write, and a failure stops the rest.
  for (const uri of removed) {
    const stop = await remove(uri);
    if (stop) return stop;
  }
  // Done once the index shows none of them (one made since, elsewhere, may remain).
  const indexed = await waitAndExpire(
    async () => (await o.left()).every((uri) => !removed.includes(uri)),
    o.tags(),
  );
  return { removed, indexed };
}
