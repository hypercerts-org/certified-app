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
import { trackServerEvent } from "@/lib/analytics";
import { tags } from "@/lib/hypercerts/cache";
import { waitAndExpire } from "@/lib/hypercerts/index-refresh";
import {
  badgeAwardIndexed,
  getIndexedEndorsement,
  getIndexedEndorsements,
} from "@/lib/hypercerts/queries";
import {
  awardedBadgeUri,
  findEndorsementDefinition,
  readRepositoryFor,
} from "@/lib/hypercerts/repo-reads";
import { resolveAccountDid } from "@/lib/hypercerts/resolve-target";
import { sdkContext, writeTo } from "@/lib/hypercerts/sdk";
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
import {
  collectionOf,
  didOf,
  ENDORSEMENT_BADGE_TYPE,
  type EndorsementRef,
  PLAIN_ENDORSEMENT,
  rkeyOf,
} from "@/lib/hypercerts/views";
import { authorizeWrite } from "@/lib/hypercerts/write-access";
import { isAtUri, isDid } from "@/lib/validate";

type Action = "endorse" | "unendorse";

/**
 * `endorsement`: the award record after the action (null after revoking).
 * `indexed`: the index showed the change before the action gave up waiting.
 */
export type EndorseResult =
  | { ok: true; endorsement: EndorsementRef; indexed: boolean }
  | ToggleFailed;
export type UnendorseResult = { ok: true; endorsement: null; indexed: boolean } | ToggleFailed;

const AWARD_COLLECTION = app.certified.badge.award.$type;

/** What went wrong, for the toast. */
const MESSAGES: Record<Action, ToggleMessages> = {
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

/** An endorsement's writer: who endorses whom, known once the request checks out. */
type Endorser = Writer & { actor: l.DidString; subject: l.DidString };

/** The session, and the explicit repository `repo`, when it may endorse `subject`. */
async function endorser(
  repo: unknown,
  subject: unknown,
  action: Action,
): Promise<Endorser | ToggleFailed> {
  if (typeof repo !== "string" || !isDid(repo) || typeof subject !== "string" || !isDid(subject)) {
    return toggleFailure(MESSAGES[action], "invalid");
  }
  const w = writer(await authorizeWrite(repo, "member"), repo, MESSAGES[action]);
  if ("ok" in w) return w;
  if (repo === subject) return toggleFailure(MESSAGES[action], "invalid", w.asOrganization);
  return { ...w, actor: repo, subject };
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

/**
 * Endorses `target` as `actor` unless the index already shows a plain
 * endorsement (`created`: false). `log` and `context` name the index check;
 * `isIndexed` tells when the index shows the new award.
 */
async function endorseOnce(o: {
  session: OAuthSession;
  actor: l.DidString;
  target: l.DidString;
  note?: string;
  log: string;
  context: Record<string, unknown>;
  isIndexed: (uri: string) => Promise<boolean>;
}) {
  const { session, actor, target, note } = o;
  let definitionUri: string | null = null;
  const result = await addOnce({
    log: o.log,
    context: o.context,
    shown: () => getIndexedEndorsement(actor, target),
    create: async () => {
      const repository = await readRepositoryFor(session, actor);
      definitionUri = await findEndorsementDefinition(repository);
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
      return { uri: made.uri, cid: made.cid };
    },
    isIndexed: (made) => o.isIndexed(made.uri),
    tags: () => endorsementTags(actor, target, [definitionUri]),
  });
  if (result.created) {
    await trackServerEvent("Endorse", {
      props: { scope: session.did === actor ? "personal" : "organization" },
    });
  }
  return result;
}

/**
 * Endorses account `subject` as explicit repository `repo`. When the index
 * already shows a plain endorsement (made in another tab, say), returns that
 * one rather than writing a duplicate.
 */
export async function endorse(input: { repo: string; subject: string }): Promise<EndorseResult> {
  let w: Endorser | ToggleFailed | undefined;
  try {
    w = await endorser(input?.repo, input?.subject, "endorse");
    if ("ok" in w) return w;
    const { session, actor, subject: target } = w;
    const { record, indexed } = await endorseOnce({
      session,
      actor,
      target,
      log: "[endorse]",
      context: { actor, target },
      isIndexed: async () => (await getIndexedEndorsement(actor, target)) !== null,
    });
    return { ok: true, endorsement: record, indexed };
  } catch (err) {
    return toggleThrew(err, "endorse", MESSAGES.endorse, w);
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
  let w: Endorser | ToggleFailed | undefined;
  try {
    w = await endorser(input?.repo, input?.subject, "unendorse");
    if ("ok" in w) return w;
    const { session, actor, subject: target, asOrganization } = w;
    const known = Array.isArray(input.uris) ? input.uris : [];
    if (
      known.length > 5 ||
      known.some((uri) => typeof uri !== "string" || !awardRkey(uri, actor))
    ) {
      return toggleFailure(MESSAGES.unendorse, "invalid", asOrganization);
    }
    const shown = async () => (await getIndexedEndorsements(actor, target)).map((a) => a.uri);
    const definitions: (string | null)[] = [];
    const done = await removeAll<ToggleFailed>({
      log: "[unendorse]",
      context: { actor, target },
      known,
      shown,
      start: async () => {
        const repo = await readRepositoryFor(session, actor);
        const context = await sdkContext(session);
        const targetOpt = writeTo(session, actor);
        return async (uri) => {
          const rkey = awardRkey(uri, actor);
          if (!rkey) return toggleFailure(MESSAGES.unendorse, "invalid", asOrganization);
          const definition = await awardedBadgeUri(repo, rkey);
          await deleteBadgeAward(context, { award: { uri } }, targetOpt);
          definitions.push(definition);
        };
      },
      left: shown,
      tags: () => endorsementTags(actor, target, definitions),
    });
    if ("ok" in done) return done;
    if (done.removed.length > 0) {
      await trackServerEvent("Unendorse", {
        props: { scope: asOrganization ? "organization" : "personal" },
      });
    }
    return { ok: true, endorsement: null, indexed: done.indexed };
  } catch (err) {
    return toggleThrew(err, "unendorse", MESSAGES.unendorse, w);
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
    return toggleFailure(MESSAGES.endorse, "invalid");
  }
  const note = (input.note ?? "").trim();
  if (note.length > 500) {
    return { ok: false, reason: "invalid", message: "Note must be 500 characters or fewer." };
  }
  let w: Writer | ToggleFailed | undefined;
  try {
    w = writer(await authorizeWrite(repo, "member"), repo, MESSAGES.endorse);
    if ("ok" in w) return w;
    const { session } = w;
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
        message: w.asOrganization ? "A group can't endorse itself." : "You can't endorse yourself.",
      };
    }
    const { record, indexed, created } = await endorseOnce({
      session,
      actor: repo,
      target: target as l.DidString,
      note: note || undefined,
      log: "[endorse] workspace",
      context: { repo, target },
      isIndexed: (uri) => badgeAwardIndexed(uri),
    });
    if (!created) {
      return { ok: false, reason: "invalid", message: "This account is already endorsed." };
    }
    return { ok: true, endorsement: record, indexed };
  } catch (err) {
    return toggleThrew(err, "endorse", MESSAGES.endorse, w);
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
    return toggleFailure(MESSAGES.unendorse, "invalid");
  }
  const rkey = awardRkey(input.awardUri, repo);
  if (!rkey) return toggleFailure(MESSAGES.unendorse, "invalid");

  let w: Writer | ToggleFailed | undefined;
  try {
    w = writer(await authorizeWrite(repo, "member"), repo, MESSAGES.unendorse);
    if ("ok" in w) return w;
    const { session } = w;
    const repository = await readRepositoryFor(session, repo);
    const definition = await awardedBadgeUri(repository, rkey);
    await deleteBadgeAward(
      await sdkContext(session),
      { award: { uri: input.awardUri } },
      writeTo(session, repo),
    );
    const indexed = await waitAndExpire(
      async () => !(await badgeAwardIndexed(input.awardUri)),
      endorsementTags(repo, input.subjectDid, [definition]),
    );
    await trackServerEvent("Unendorse", {
      props: { scope: w.asOrganization ? "organization" : "personal" },
    });
    return { ok: true, endorsement: null, indexed };
  } catch (err) {
    return toggleThrew(err, "unendorse", MESSAGES.unendorse, w);
  }
}
