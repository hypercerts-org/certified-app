"use server";

// Endorse and unendorse an account, as the account the user acts as (their own,
// or an organization through CGS). Endorsing uses the Hypercerts SDK's
// awardBadge: on the first endorsement it creates the account's plain
// "Endorsement" badge definition (badgeType "endorsement") alongside the award;
// on subsequent endorsements it reuses that definition by URI. Revoking uses
// the SDK's deleteBadgeAward. Each action waits for the index to show the
// change, then expires every cached page it affects.

import type { l } from "@atproto/lex";
import type { OAuthSession } from "@atproto/oauth-client-node";
import { app } from "@hypercerts-org/lexicon";
import { awardBadge, deleteBadgeAward } from "@hypercerts-org/sdk/badge";
import { tags } from "@/lib/hypercerts/cache";
import { waitAndExpire } from "@/lib/hypercerts/index-refresh";
import {
  clearPendingEndorsementGiven,
  recordPendingEndorsementGiven,
  recordPendingEndorsementRevoked,
} from "@/lib/hypercerts/pending-writes";
import {
  badgeAwardIndexed,
  getActorCards,
  getIndexedEndorsement,
  getIndexedEndorsements,
} from "@/lib/hypercerts/queries";
import { findEndorsementDefinition, readRepositoryFor } from "@/lib/hypercerts/repo-reads";
import { resolveAccountDid } from "@/lib/hypercerts/resolve-target";
import { sdkContext, writeFailure, writeTo } from "@/lib/hypercerts/sdk";
import {
  collectionOf,
  didOf,
  ENDORSEMENT_BADGE_TYPE,
  type EndorsementRef,
  formatDate,
  PLAIN_ENDORSEMENT,
  rkeyOf,
} from "@/lib/hypercerts/views";
import { authorizeWrite } from "@/lib/hypercerts/write-access";
import { SIGN_IN_DOESNT_ALLOW } from "@/lib/hypercerts/write-messages";
import { logError } from "@/lib/log";
import { isAtUri, isDid } from "@/lib/validate";

type EndorseFailure = "signed-out" | "forbidden" | "invalid" | "unknown" | "unavailable";
type Action = "endorse" | "unendorse";

export type EndorseFailed = { ok: false; reason: EndorseFailure; message: string };
/**
 * `endorsement`: the award record after the action (null after revoking).
 * `indexed`: the index showed the change before the action gave up waiting.
 */
export type EndorseResult =
  | { ok: true; endorsement: EndorsementRef; indexed: boolean }
  | EndorseFailed;
export type UnendorseResult = { ok: true; endorsement: null; indexed: boolean } | EndorseFailed;

const AWARD_COLLECTION = app.certified.badge.award.$type;

/** What went wrong, for the toast. */
const MESSAGES: Record<Action, Record<EndorseFailure, string>> = {
  endorse: {
    "signed-out": "Your session has ended. Sign in again to endorse accounts.",
    forbidden: "The group refused the endorsement. Check that you're still a member.",
    invalid: "This account can't be endorsed.",
    unknown: "We couldn't confirm the endorsement. Reload to check.",
    unavailable: "The endorsement didn't go through. Please try again.",
  },
  unendorse: {
    "signed-out": "Your session has ended. Sign in again to revoke endorsements.",
    forbidden: "Only the group's admins and owners can revoke an endorsement another member made.",
    invalid: "This endorsement couldn't be revoked.",
    unknown: "We couldn't confirm revoking the endorsement. Reload to check.",
    unavailable: "Revoking the endorsement didn't go through. Please try again.",
  },
};

/**
 * `asOrganization`: the write went through CGS, where any member may endorse,
 * but only admins and owners may delete a record another member made; refused
 * for a personal account, the sign-in is at fault.
 */
function message(reason: EndorseFailure, action: Action, asOrganization: boolean) {
  if (reason === "forbidden" && !asOrganization) return SIGN_IN_DOESNT_ALLOW;
  return MESSAGES[action][reason];
}

/** Who writes, and how: known once the request checks out. */
type Writer = {
  session: OAuthSession;
  actor: l.DidString;
  subject: l.DidString;
  asOrganization: boolean;
};

const failure = (reason: EndorseFailure, action: Action, w?: Partial<Writer>): EndorseFailed => ({
  ok: false,
  reason,
  message: message(reason, action, w?.asOrganization ?? false),
});

/** The session, and the explicit repository `repo`, when it may endorse `subject`. */
async function writer(
  repo: unknown,
  subject: unknown,
  action: Action,
): Promise<Writer | EndorseFailed> {
  if (typeof repo !== "string" || !isDid(repo) || typeof subject !== "string" || !isDid(subject)) {
    return failure("invalid", action);
  }
  const access = await authorizeWrite(repo, "member");
  const asOrganization = access.asOrg;
  if (!access.ok) return failure(access.reason, action, { asOrganization });
  if (repo === subject) return failure("invalid", action, { asOrganization });
  return {
    session: access.session,
    asOrganization,
    actor: repo as l.DidString,
    subject: subject as l.DidString,
  };
}

/** The record key of a badge award URI belonging to `actor`, or null. */
function awardRkey(uri: string, actor: string): string | null {
  if (!isAtUri(uri) || didOf(uri) !== actor || collectionOf(uri) !== AWARD_COLLECTION) {
    return null;
  }
  return rkeyOf(uri);
}

/**
 * Cache tags an endorsement of `subject` by `actor` changes: what shows it,
 * both accounts' pages and its badge's page.
 */
function endorsementTags(
  actor: string,
  subject: string,
  definitions: (string | null | undefined)[],
): string[] {
  const badgePages = [...new Set(definitions)].flatMap((uri) => (uri ? [tags.badge(uri)] : []));
  return [
    tags.badges(actor),
    ...badgePages,
    ...[actor, subject].flatMap((did) => [tags.endorsements(did), tags.feed(did)]),
  ];
}

async function issueEndorsement(
  session: OAuthSession,
  actor: l.DidString,
  target: l.DidString,
  note: string | undefined,
  waitUntilIndexed: (uri: string) => Promise<boolean>,
): Promise<EndorseResult> {
  const repository = await readRepositoryFor(session, actor);
  const definitionUri = await findEndorsementDefinition(repository);
  const made = await awardBadge(
    await sdkContext(session),
    {
      definition: definitionUri
        ? { uri: definitionUri }
        : { title: PLAIN_ENDORSEMENT, badgeType: ENDORSEMENT_BADGE_TYPE },
      subject: { did: target },
      ...(note && { note }),
    },
    writeTo(session, actor),
  );
  const indexed = await waitAndExpire(
    () => waitUntilIndexed(made.uri),
    endorsementTags(actor, target, [definitionUri]),
  );
  if (!indexed) {
    const cards = await getActorCards([target]).catch(() => []);
    const targetCard = cards[0] ?? {
      did: target,
      handle: null,
      displayName: target,
      description: null,
      avatarUrl: null,
      isOrganization: false,
    };
    await recordPendingEndorsementGiven(actor, {
      uri: made.uri,
      actor: targetCard,
      note: note ?? null,
      date: formatDate(new Date().toISOString()),
    });
  }
  return { ok: true, endorsement: { uri: made.uri, cid: made.cid }, indexed };
}

/**
 * Endorses account `subject` as explicit repository `repo`. When the index
 * already shows a plain endorsement (made in another tab, say), returns that
 * one rather than writing a duplicate.
 */
export async function endorse(input: { repo: string; subject: string }): Promise<EndorseResult> {
  let w: Writer | EndorseFailed | undefined;
  try {
    w = await writer(input?.repo, input?.subject, "endorse");
    if ("ok" in w) return w;
    const { session, actor, subject: target } = w;
    const existing = await getIndexedEndorsement(actor, target).catch((err) => {
      logError("[endorse] index check failed", err, { actor, target });
      return null;
    });
    if (existing) return { ok: true, endorsement: existing, indexed: true };

    return await issueEndorsement(
      session,
      actor,
      target,
      undefined,
      async () => (await getIndexedEndorsement(actor, target)) !== null,
    );
  } catch (err) {
    return failure(writeFailure(err, "endorse"), "endorse", w && !("ok" in w) ? w : undefined);
  }
}

/**
 * Revokes plain endorsement(s) of `subject` from `repo`: deletes the award
 * records the browser knows of (`uris`: one the index didn't show yet) and any
 * the index shows. Safe to repeat.
 */
export async function unendorse(input: {
  repo: string;
  subject: string;
  uris: string[];
}): Promise<UnendorseResult> {
  let w: Writer | EndorseFailed | undefined;
  try {
    w = await writer(input?.repo, input?.subject, "unendorse");
    if ("ok" in w) return w;
    const { session, actor, subject: target } = w;
    const known = Array.isArray(input.uris) ? input.uris : [];
    if (
      known.length > 5 ||
      known.some((uri) => typeof uri !== "string" || !awardRkey(uri, actor))
    ) {
      return failure("invalid", "unendorse", w);
    }
    const shown = await getIndexedEndorsements(actor, target).catch((err) => {
      logError("[unendorse] index check failed", err, { actor, target });
      return [];
    });
    const removed = [...new Set([...known, ...shown.map((award) => award.uri)])];
    const repo = await readRepositoryFor(session, actor);
    const context = await sdkContext(session);
    const targetOpt = writeTo(session, actor);
    // One at a time: each is its own write, and a failure stops the rest.
    const definitions: (string | null)[] = [];
    for (const uri of removed) {
      const rkey = awardRkey(uri, actor);
      if (!rkey) return failure("invalid", "unendorse", w);
      const award = await repo.getRecord(AWARD_COLLECTION, rkey).catch(() => null);
      await deleteBadgeAward(context, { award: { uri } }, targetOpt);
      const badge = (award?.value as { badge?: { uri?: unknown } } | undefined)?.badge;
      definitions.push(typeof badge?.uri === "string" ? badge.uri : null);
    }
    // Done once the index shows none of the removed awards.
    const indexed = await waitAndExpire(
      async () => {
        const left = await getIndexedEndorsements(actor, target);
        return left.every((award) => !removed.includes(award.uri));
      },
      endorsementTags(actor, target, definitions),
    );
    if (indexed) {
      await clearPendingEndorsementGiven(actor, removed);
    } else {
      await Promise.all(removed.map((uri) => recordPendingEndorsementRevoked(actor, uri)));
    }
    return { ok: true, endorsement: null, indexed };
  } catch (err) {
    return failure(writeFailure(err, "unendorse"), "unendorse", w && !("ok" in w) ? w : undefined);
  }
}

/**
 * Endorses an account (by handle, DID, or Certified profile URL) from a
 * workspace, with an optional note (up to 500 characters). Reuses or creates
 * `repo`'s canonical "Endorsement" definition.
 */
export async function endorseFromWorkspace(
  repo: string,
  input: { target: string; note?: string },
): Promise<EndorseResult> {
  if (
    typeof repo !== "string" ||
    !isDid(repo) ||
    typeof input?.target !== "string" ||
    (input.note !== undefined && typeof input.note !== "string")
  ) {
    return failure("invalid", "endorse");
  }
  const note = (input.note ?? "").trim();
  if (note.length > 500) {
    return { ok: false, reason: "invalid", message: "Note must be 500 characters or fewer." };
  }
  let asOrganization = false;
  try {
    const access = await authorizeWrite(repo, "member");
    asOrganization = access.asOrg;
    if (!access.ok) return failure(access.reason, "endorse", { asOrganization });
    const { session } = access;
    const target = await resolveAccountDid(input.target);
    if (!target) {
      return {
        ok: false,
        reason: "invalid",
        message: "Couldn't find that account. Enter a username, DID, or Certified profile link.",
      };
    }
    if (target === repo) {
      return {
        ok: false,
        reason: "invalid",
        message: asOrganization ? "A group can't endorse itself." : "You can't endorse yourself.",
      };
    }
    const existing = await getIndexedEndorsement(repo, target).catch((err) => {
      logError("[endorse] workspace index check failed", err, { repo, target });
      return null;
    });
    if (existing) {
      return { ok: false, reason: "invalid", message: "This account is already endorsed." };
    }

    return await issueEndorsement(
      session,
      repo as l.DidString,
      target as l.DidString,
      note || undefined,
      (uri) => badgeAwardIndexed(uri),
    );
  } catch (err) {
    return failure(writeFailure(err, "endorse"), "endorse", { asOrganization });
  }
}

/** Revokes a specific endorsement award from `repo`'s Workspace → Endorsements → Given tab. */
export async function revokeEndorsement(
  repo: string,
  input: { awardUri: string; subjectDid: string },
): Promise<UnendorseResult> {
  if (
    typeof repo !== "string" ||
    !isDid(repo) ||
    typeof input?.awardUri !== "string" ||
    typeof input?.subjectDid !== "string" ||
    !isDid(input.subjectDid)
  ) {
    return failure("invalid", "unendorse");
  }
  const rkey = awardRkey(input.awardUri, repo);
  if (!rkey) return failure("invalid", "unendorse");

  let asOrganization = false;
  try {
    const access = await authorizeWrite(repo, "member");
    asOrganization = access.asOrg;
    if (!access.ok) return failure(access.reason, "unendorse", { asOrganization });
    const { session } = access;
    const repository = await readRepositoryFor(session, repo as l.DidString);
    const award = await repository.getRecord(AWARD_COLLECTION, rkey).catch(() => null);
    await deleteBadgeAward(
      await sdkContext(session),
      { award: { uri: input.awardUri } },
      writeTo(session, repo),
    );
    const badge = (award?.value as { badge?: { uri?: unknown } } | undefined)?.badge;
    const definition = typeof badge?.uri === "string" ? badge.uri : null;
    const indexed = await waitAndExpire(
      async () => !(await badgeAwardIndexed(input.awardUri)),
      endorsementTags(repo, input.subjectDid, [definition]),
    );
    if (indexed) {
      await clearPendingEndorsementGiven(repo, [input.awardUri]);
    } else {
      await recordPendingEndorsementRevoked(repo, input.awardUri);
    }
    return { ok: true, endorsement: null, indexed };
  } catch (err) {
    return failure(writeFailure(err, "unendorse"), "unendorse", { asOrganization });
  }
}
