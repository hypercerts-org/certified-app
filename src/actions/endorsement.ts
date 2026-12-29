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
import { type AwardBadgeInput, awardBadge, deleteBadgeAward } from "@hypercerts-org/sdk/badge";
import type { AtUri, Did } from "@/lib/records/identifiers";
import { isAtUri } from "@/lib/records/validate";
import {
  getIndexedEndorsement,
  getIndexedEndorsements,
  isBadgeAwardIndexed,
} from "@/server/hypercerts/queries";
import { ReadPagesTruncatedError } from "@/server/hypercerts/read-pages";
import {
  type EndorsementRef,
  getCollectionFromUri,
  getDidFromUri,
  getRkeyFromUri,
} from "@/server/hypercerts/views";
import { atUri, did, knownUris, parseInput, text } from "@/server/hypercerts/write/action-input";
import { getEndorsementTags, toEndorsementBadge } from "@/server/hypercerts/write/endorsements";
import { findIndexed } from "@/server/hypercerts/write/index-lookup";
import { waitAndExpire } from "@/server/hypercerts/write/index-refresh";
import {
  findEndorsementDefinition,
  getReadRepository,
  readAwardedBadgeUri,
} from "@/server/hypercerts/write/repo-reads";
import { resolveAccountDid } from "@/server/hypercerts/write/resolve-target";
import { getSdkContext, getWriteFailure, getWriteOptions } from "@/server/hypercerts/write/sdk";
import { authorizeWrite } from "@/server/hypercerts/write/write-access";
import {
  type ActionFailed,
  type ActionFailure,
  buildFailure,
  buildInvalidFailure,
} from "@/server/hypercerts/write/write-messages";
import { trackServerEvent } from "@/server/telemetry/analytics";

type Action = "endorse" | "unendorse";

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
function getAwardRkey(uri: AtUri, actor: Did): string | null {
  if (
    !isAtUri(uri) ||
    getDidFromUri(uri) !== actor ||
    getCollectionFromUri(uri) !== AWARD_COLLECTION
  ) {
    return null;
  }
  return getRkeyFromUri(uri);
}

async function createEndorsement(
  session: OAuthSession,
  actor: l.DidString,
  target: l.DidString,
  note: string | undefined,
  waitUntilIndexed: (uri: AtUri) => Promise<boolean>,
): Promise<EndorseResult> {
  const repository = await getReadRepository(session, actor);
  const definitionUri = await findEndorsementDefinition(repository);
  const context = await getSdkContext(session);
  const writeOptions = getWriteOptions(session, actor);
  const newEndorsement: AwardBadgeInput = {
    definition: toEndorsementBadge(definitionUri),
    subject: { did: target },
    ...(note && { note }),
  };
  const made = await awardBadge(context, newEndorsement, writeOptions);
  const indexed = await waitAndExpire(
    () => waitUntilIndexed(made.uri),
    getEndorsementTags(actor, [target], [definitionUri]),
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
export async function endorse(input: { repo: Did; subject: Did }): Promise<EndorseResult> {
  const checked = parseInput(WRITER_INPUT, input);
  if (!checked) return buildFailure("invalid", MESSAGES.endorse);
  const { repo: actor, subject: target } = checked;
  let asOrganization = false;
  try {
    const access = await authorizeWrite(actor, "member");
    asOrganization = access.asOrganization;
    if (!access.ok) return buildFailure(access.reason, MESSAGES.endorse, asOrganization);
    if (actor === target) return buildFailure("invalid", MESSAGES.endorse);
    const { session } = access;
    const existing = await findIndexed(
      () => getIndexedEndorsement(actor, target),
      "[endorse] index check failed",
      { actor, target },
    );
    if (existing.status === "unavailable")
      return buildFailure("unavailable", MESSAGES.endorse, asOrganization);
    if (existing.status === "found") {
      return { ok: true, endorsement: existing.value, indexed: true };
    }

    return await createEndorsement(
      session,
      actor,
      target,
      undefined,
      async () => (await getIndexedEndorsement(actor, target)) !== null,
    );
  } catch (err) {
    return buildFailure(getWriteFailure(err, "endorse"), MESSAGES.endorse, asOrganization);
  }
}

/**
 * Revokes plain endorsement(s) of `subject` from `repo`: deletes the award
 * records the browser knows of (`uris`: one the index didn't show yet) and any
 * the index shows. Safe to repeat.
 */
export async function unendorse(input: {
  repo: Did;
  subject: Did;
  uris: AtUri[];
}): Promise<UnendorseResult> {
  const checked = parseInput(WRITER_INPUT, input);
  if (!checked) return buildFailure("invalid", MESSAGES.unendorse);
  const { repo: actor, subject: target } = checked;
  let asOrganization = false;
  try {
    const access = await authorizeWrite(actor, "member");
    asOrganization = access.asOrganization;
    if (!access.ok) return buildFailure(access.reason, MESSAGES.unendorse, asOrganization);
    if (actor === target) return buildFailure("invalid", MESSAGES.unendorse);
    const { session } = access;
    const known = parseInput(knownUris, input.uris);
    if (!known || known.some((uri) => !getAwardRkey(uri, actor))) {
      return buildFailure("invalid", MESSAGES.unendorse);
    }
    const shown = await findIndexed(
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
      return buildFailure("unavailable", MESSAGES.unendorse, asOrganization);
    }
    const removed = [
      ...new Set([
        ...known,
        ...(shown.status === "found" ? shown.value.map((award) => award.uri) : []),
      ]),
    ];
    const repo = await getReadRepository(session, actor);
    const context = await getSdkContext(session);
    const writeOptions = getWriteOptions(session, actor);
    // One at a time: each is its own write, and a failure stops the rest.
    const definitions: (AtUri | null)[] = [];
    for (const uri of removed) {
      const rkey = getAwardRkey(uri, actor);
      if (!rkey) return buildFailure("invalid", MESSAGES.unendorse);
      const definition = await readAwardedBadgeUri(repo, rkey);
      await deleteBadgeAward(context, { award: { uri } }, writeOptions);
      definitions.push(definition);
    }
    // A duplicate still in the index means revocation isn't confirmed.
    const indexed = await waitAndExpire(
      async () => {
        const left = await getIndexedEndorsements(actor, target);
        return left.length === 0;
      },
      getEndorsementTags(actor, [target], definitions),
    );
    if (removed.length > 0) {
      await trackServerEvent("Unendorse", {
        props: { scope: asOrganization ? "organization" : "personal" },
      });
    }
    return { ok: true, endorsement: null, indexed };
  } catch (err) {
    return buildFailure(getWriteFailure(err, "unendorse"), MESSAGES.unendorse, asOrganization);
  }
}

/**
 * Endorses an account (by handle, DID, or Certified profile URL) from a
 * workspace, with an optional note. Reuses or creates
 * `repo`'s canonical "Endorsement" definition.
 */
export async function endorseFromWorkspace(
  repo: Did,
  input: { target: string; note?: string },
): Promise<EndorseResult> {
  const checked = parseInput(WORKSPACE_ENDORSE_INPUT, { repo, input });
  if (!checked) return buildFailure("invalid", MESSAGES.endorse);
  const note = checked.input.note?.trim();
  let asOrganization = false;
  try {
    const access = await authorizeWrite(checked.repo, "member");
    asOrganization = access.asOrganization;
    if (!access.ok) return buildFailure(access.reason, MESSAGES.endorse, asOrganization);
    const { session } = access;
    const target = await resolveAccountDid(checked.input.target);
    if (!target) {
      return buildInvalidFailure(
        "Couldn't find that account. Enter a username, DID, or Certified profile link.",
      );
    }
    if (target === checked.repo) {
      return buildInvalidFailure(
        asOrganization ? "A group can't endorse itself." : "You can't endorse yourself.",
      );
    }
    const existing = await findIndexed(
      () => getIndexedEndorsement(checked.repo, target),
      "[endorse] workspace index check failed",
      { repo: checked.repo, target },
    );
    if (existing.status === "unavailable")
      return buildFailure("unavailable", MESSAGES.endorse, asOrganization);
    if (existing.status === "found") {
      return buildInvalidFailure("This account is already endorsed.");
    }

    return await createEndorsement(session, checked.repo, target, note || undefined, (uri) =>
      isBadgeAwardIndexed(uri),
    );
  } catch (err) {
    return buildFailure(getWriteFailure(err, "endorse"), MESSAGES.endorse, asOrganization);
  }
}

/** Revokes a specific endorsement award from `repo`'s Workspace → Endorsements → Given tab. */
export async function revokeEndorsement(
  repo: Did,
  input: { awardUri: AtUri; subjectDid: Did },
): Promise<UnendorseResult> {
  const checked = parseInput(REVOKE_INPUT, { repo, input });
  if (!checked) return buildFailure("invalid", MESSAGES.unendorse);
  const { awardUri, subjectDid } = checked.input;
  const rkey = getAwardRkey(awardUri, checked.repo);
  if (!rkey) return buildFailure("invalid", MESSAGES.unendorse);

  let asOrganization = false;
  try {
    const access = await authorizeWrite(checked.repo, "member");
    asOrganization = access.asOrganization;
    if (!access.ok) return buildFailure(access.reason, MESSAGES.unendorse, asOrganization);
    const { session } = access;
    const repository = await getReadRepository(session, checked.repo);
    const definition = await readAwardedBadgeUri(repository, rkey);
    const context = await getSdkContext(session);
    const writeOptions = getWriteOptions(session, checked.repo);
    await deleteBadgeAward(context, { award: { uri: awardUri } }, writeOptions);
    const indexed = await waitAndExpire(
      async () => !(await isBadgeAwardIndexed(awardUri)),
      getEndorsementTags(checked.repo, [subjectDid], [definition]),
    );
    await trackServerEvent("Unendorse", {
      props: { scope: asOrganization ? "organization" : "personal" },
    });
    return { ok: true, endorsement: null, indexed };
  } catch (err) {
    return buildFailure(getWriteFailure(err, "unendorse"), MESSAGES.unendorse, asOrganization);
  }
}
