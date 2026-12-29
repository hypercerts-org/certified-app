"use server";

// Endorse and unendorse an account, as the account the user acts as (their own,
// or an organization through CGS). Endorsing uses the Hypercerts SDK's
// awardBadge: on the first endorsement it creates the account's plain
// "Endorsement" badge definition (badgeType "endorsement") alongside the award;
// on subsequent endorsements it reuses that definition by URI. Revoking uses
// the SDK's deleteBadgeAward. Each action waits for the index to show the
// change, then expires every cached page it affects.

import { l } from "@atproto/lex";
import type { OAuthSession } from "@atproto/oauth-client-node";
import { app } from "@hypercerts-org/lexicon";
import { awardBadge, deleteBadgeAward } from "@hypercerts-org/sdk/badge";
import { isAtUri } from "@/lib/records/validate";
import { withinRateLimit } from "@/server/http/rate-limit";
import {
  badgeAwardIndexed,
  getIndexedEndorsement,
  getIndexedEndorsements,
} from "@/server/hypercerts/queries";
import { ReadPagesTruncatedError } from "@/server/hypercerts/read-pages";
import { collectionOf, didOf, type EndorsementRef, rkeyOf } from "@/server/hypercerts/views";
import { atUri, did, knownUris, parseInput, text } from "@/server/hypercerts/write/action-input";
import { endorsementBadge, endorsementTags } from "@/server/hypercerts/write/endorsements";
import { lookupIndexed } from "@/server/hypercerts/write/index-lookup";
import { waitAndExpire } from "@/server/hypercerts/write/index-refresh";
import {
  awardedBadgeUri,
  findEndorsementDefinition,
  readRepositoryFor,
} from "@/server/hypercerts/write/repo-reads";
import { resolveAccountDid } from "@/server/hypercerts/write/resolve-target";
import { sdkContext, writeFailure, writeTo } from "@/server/hypercerts/write/sdk";
import { authorizeWrite } from "@/server/hypercerts/write/write-access";
import {
  type ActionFailed,
  type ActionFailure,
  failed,
  invalidInput,
  tooFast,
} from "@/server/hypercerts/write/write-messages";
import { trackServerEvent } from "@/server/telemetry/analytics";

type Action = "endorse" | "unendorse";
const ENDORSEMENT_RATE_LIMIT = 60;

/**
 * `endorsement`: the award record after the action (null after revoking).
 * `indexed`: the index showed the change before the action gave up waiting.
 */
export type EndorseResult =
  { ok: true; endorsement: EndorsementRef; indexed: boolean } | ActionFailed;
export type UnendorseResult = { ok: true; endorsement: null; indexed: boolean } | ActionFailed;

const AWARD_COLLECTION = app.certified.badge.award.$type;
const WRITER_INPUT = l.object({ repo: did, subject: did });
const WORKSPACE_ENDORSE_INPUT = l.object({
  repo: did,
  input: l.object({ target: text, note: l.optional(text) }),
});
const REVOKE_INPUT = l.object({
  repo: did,
  input: l.object({ awardUri: atUri, subjectDid: did }),
});

/**
 * What went wrong, for the toast. `forbidden` is what a group's refusal says:
 * any member may endorse, but only admins and owners may delete a record
 * another member made.
 */
const MESSAGES: Record<Action, Record<ActionFailure, string>> = {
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

/** The record key of a badge award URI belonging to `actor`, or null. */
function awardRkey(uri: string, actor: string): string | null {
  if (!isAtUri(uri) || didOf(uri) !== actor || collectionOf(uri) !== AWARD_COLLECTION) {
    return null;
  }
  return rkeyOf(uri);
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
      definition: endorsementBadge(definitionUri),
      subject: { did: target },
      ...(note && { note }),
    },
    writeTo(session, actor),
  );
  const indexed = await waitAndExpire(
    () => waitUntilIndexed(made.uri),
    endorsementTags(actor, [target], [definitionUri]),
  );
  await trackServerEvent("Endorse", {
    props: { scope: session.did === actor ? "personal" : "organization" },
  });
  return { ok: true, endorsement: { uri: made.uri, cid: made.cid }, indexed };
}

/**
 * Endorses account `subject` as explicit repository `repo`. When the index
 * already shows a plain endorsement (made in another tab, say), returns that
 * one rather than writing a duplicate.
 */
export async function endorse(input: { repo: string; subject: string }): Promise<EndorseResult> {
  const checked = parseInput(WRITER_INPUT, input);
  if (!checked) return failed("invalid", MESSAGES.endorse);
  const { repo: actor, subject: target } = checked;
  let asOrg = false;
  try {
    const access = await authorizeWrite(actor, "member");
    asOrg = access.asOrg;
    if (!access.ok) return failed(access.reason, MESSAGES.endorse, asOrg);
    if (actor === target) return failed("invalid", MESSAGES.endorse);
    const { session } = access;
    if (!(await withinRateLimit(`write:endorsement:${session.did}`, ENDORSEMENT_RATE_LIMIT))) {
      return tooFast();
    }
    const existing = await lookupIndexed(
      () => getIndexedEndorsement(actor, target),
      "[endorse] index check failed",
      { actor, target },
    );
    if (existing.status === "unavailable") return failed("unavailable", MESSAGES.endorse, asOrg);
    if (existing.status === "found") {
      return { ok: true, endorsement: existing.value, indexed: true };
    }

    return await issueEndorsement(
      session,
      actor,
      target,
      undefined,
      async () => (await getIndexedEndorsement(actor, target)) !== null,
    );
  } catch (err) {
    return failed(writeFailure(err, "endorse"), MESSAGES.endorse, asOrg);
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
  const checked = parseInput(WRITER_INPUT, input);
  if (!checked) return failed("invalid", MESSAGES.unendorse);
  const { repo: actor, subject: target } = checked;
  let asOrg = false;
  try {
    const access = await authorizeWrite(actor, "member");
    asOrg = access.asOrg;
    if (!access.ok) return failed(access.reason, MESSAGES.unendorse, asOrg);
    if (actor === target) return failed("invalid", MESSAGES.unendorse);
    const { session } = access;
    const known = parseInput(knownUris, input.uris);
    if (!known || known.some((uri) => !awardRkey(uri, actor))) {
      return failed("invalid", MESSAGES.unendorse);
    }
    if (!(await withinRateLimit(`write:endorsement:${session.did}`, ENDORSEMENT_RATE_LIMIT))) {
      return tooFast();
    }
    const shown = await lookupIndexed(
      async () => {
        const awards = await getIndexedEndorsements(actor, target);
        return awards.length > 0 ? awards : null;
      },
      "[unendorse] index check failed",
      { actor, target },
    );
    if (
      shown.status === "unavailable" &&
      (known.length === 0 || shown.cause instanceof ReadPagesTruncatedError)
    ) {
      // An incomplete scan may have discarded other matching awards.
      return failed("unavailable", MESSAGES.unendorse, asOrg);
    }
    const removed = [
      ...new Set([
        ...known,
        ...(shown.status === "found" ? shown.value.map((award) => award.uri) : []),
      ]),
    ];
    const repo = await readRepositoryFor(session, actor);
    const context = await sdkContext(session);
    const targetOpt = writeTo(session, actor);
    // One at a time: each is its own write, and a failure stops the rest.
    const definitions: (string | null)[] = [];
    for (const uri of removed) {
      const rkey = awardRkey(uri, actor);
      if (!rkey) return failed("invalid", MESSAGES.unendorse);
      const definition = await awardedBadgeUri(repo, rkey);
      await deleteBadgeAward(context, { award: { uri } }, targetOpt);
      definitions.push(definition);
    }
    // A duplicate still in the index means revocation isn't confirmed.
    const indexed = await waitAndExpire(
      async () => {
        const left = await getIndexedEndorsements(actor, target);
        return left.length === 0;
      },
      endorsementTags(actor, [target], definitions),
    );
    if (removed.length > 0) {
      await trackServerEvent("Unendorse", {
        props: { scope: asOrg ? "organization" : "personal" },
      });
    }
    return { ok: true, endorsement: null, indexed };
  } catch (err) {
    return failed(writeFailure(err, "unendorse"), MESSAGES.unendorse, asOrg);
  }
}

/**
 * Endorses an account (by handle, DID, or Certified profile URL) from a
 * workspace, with an optional note. Reuses or creates
 * `repo`'s canonical "Endorsement" definition.
 */
export async function endorseFromWorkspace(
  repo: string,
  input: { target: string; note?: string },
): Promise<EndorseResult> {
  const checked = parseInput(WORKSPACE_ENDORSE_INPUT, { repo, input });
  if (!checked) return failed("invalid", MESSAGES.endorse);
  const note = input.note?.trim();
  let asOrg = false;
  try {
    const access = await authorizeWrite(checked.repo, "member");
    asOrg = access.asOrg;
    if (!access.ok) return failed(access.reason, MESSAGES.endorse, asOrg);
    const { session } = access;
    if (!(await withinRateLimit(`write:endorsement:${session.did}`, ENDORSEMENT_RATE_LIMIT))) {
      return tooFast();
    }
    const target = await resolveAccountDid(input.target);
    if (!target) {
      return invalidInput(
        "Couldn't find that account. Enter a username, DID, or Certified profile link.",
      );
    }
    if (target === checked.repo) {
      return invalidInput(asOrg ? "A group can't endorse itself." : "You can't endorse yourself.");
    }
    const existing = await lookupIndexed(
      () => getIndexedEndorsement(checked.repo, target),
      "[endorse] workspace index check failed",
      { repo: checked.repo, target },
    );
    if (existing.status === "unavailable") return failed("unavailable", MESSAGES.endorse, asOrg);
    if (existing.status === "found") {
      return invalidInput("This account is already endorsed.");
    }

    return await issueEndorsement(
      session,
      checked.repo,
      target as l.DidString,
      note || undefined,
      (uri) => badgeAwardIndexed(uri),
    );
  } catch (err) {
    return failed(writeFailure(err, "endorse"), MESSAGES.endorse, asOrg);
  }
}

/** Revokes a specific endorsement award from `repo`'s Workspace → Endorsements → Given tab. */
export async function revokeEndorsement(
  repo: string,
  input: { awardUri: string; subjectDid: string },
): Promise<UnendorseResult> {
  const checked = parseInput(REVOKE_INPUT, { repo, input });
  if (!checked) return failed("invalid", MESSAGES.unendorse);
  const rkey = awardRkey(input.awardUri, checked.repo);
  if (!rkey) return failed("invalid", MESSAGES.unendorse);

  let asOrg = false;
  try {
    const access = await authorizeWrite(checked.repo, "member");
    asOrg = access.asOrg;
    if (!access.ok) return failed(access.reason, MESSAGES.unendorse, asOrg);
    const { session } = access;
    if (!(await withinRateLimit(`write:endorsement:${session.did}`, ENDORSEMENT_RATE_LIMIT))) {
      return tooFast();
    }
    const repository = await readRepositoryFor(session, checked.repo);
    const definition = await awardedBadgeUri(repository, rkey);
    await deleteBadgeAward(
      await sdkContext(session),
      { award: { uri: input.awardUri } },
      writeTo(session, checked.repo),
    );
    const indexed = await waitAndExpire(
      async () => !(await badgeAwardIndexed(input.awardUri)),
      endorsementTags(repo, [input.subjectDid], [definition]),
    );
    await trackServerEvent("Unendorse", {
      props: { scope: asOrg ? "organization" : "personal" },
    });
    return { ok: true, endorsement: null, indexed };
  } catch (err) {
    return failed(writeFailure(err, "unendorse"), MESSAGES.unendorse, asOrg);
  }
}
