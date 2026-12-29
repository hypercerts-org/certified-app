"use server";

// Workspace badge actions: creating badge definitions, awarding badges to
// accounts or records, and accepting or rejecting received badge awards — all
// written with @hypercerts-org/sdk/badge (personal PDS, or CGS for an
// organization). Each waits briefly for the index, then expires affected tags.

import { l } from "@atproto/lex";
import { app } from "@hypercerts-org/lexicon";
import {
  type AwardBadgeInput,
  awardBadge,
  type BadgeDefinitionInput,
  createBadgeDefinition,
  respondToBadgeAward,
} from "@hypercerts-org/sdk/badge";
import { getPluralForm } from "@/lib/format";
import { MAX_ALLOWED_ISSUERS, MAX_RECIPIENTS } from "@/lib/forms/badge-rules";
import { getBadgeHref } from "@/lib/navigation/routes";
import type { AtUri, Did } from "@/lib/records/identifiers";
import { normalizeUrl } from "@/lib/safe-url";
import { consumeRateLimit } from "@/server/http/rate-limit";
import { tags } from "@/server/hypercerts/cache";
import {
  getIndexedBadgeAwardResponse,
  isBadgeAwardIndexed,
  isBadgeDefinitionIndexed,
} from "@/server/hypercerts/queries";
import { getDidFromUri, getRkeyFromUri } from "@/server/hypercerts/views";
import {
  createRecordUriSchema,
  day,
  did,
  newImage,
  parseInput,
  text,
  webAddress,
} from "@/server/hypercerts/write/action-input";
import { waitAndExpire } from "@/server/hypercerts/write/index-refresh";
import { resolveAccountDid, resolveAwardSubject } from "@/server/hypercerts/write/resolve-target";
import { getSdkContext, getWriteFailure, getWriteOptions } from "@/server/hypercerts/write/sdk";
import { authorizeWrite } from "@/server/hypercerts/write/write-access";
import {
  type ActionFailed,
  type ActionFailure,
  buildFailure,
  buildInvalidFailure,
  buildTooFastFailure,
} from "@/server/hypercerts/write/write-messages";
import { trackServerEvent } from "@/server/telemetry/analytics";

export type RespondBadgeResult =
  { ok: true; response: "accepted" | "rejected"; indexed: boolean } | ActionFailed;

export type CreateBadgeResult =
  | { ok: true; uri: AtUri; href: string; indexed: boolean }
  | (ActionFailed & { fields?: Record<string, string> });

type BatchAwardBadgeResult =
  { ok: true; count: number; uris: AtUri[]; indexed: boolean } | ActionFailed;

/** A new badge as its form sends it. */
export type NewBadge = {
  title: string;
  badgeType: string;
  description: string;
  icon: Blob | null;
  /** Who may award it, as DIDs, usernames or profile links; or anyone (null). */
  allowedIssuers: string[] | null;
};

/** What an award's form sends: the recipients as entered, and what each award says. */
export type NewAwards = {
  definitionUri: AtUri;
  subjects: string[];
  note: string;
  url: string;
  /** The last day it is valid, as YYYY-MM-DD, or empty. */
  validUntil: string;
};

// The forms tell people what to fix. These only refuse what the forms wouldn't
// send, and lists too long to look up; the SDK checks the records themselves.
const RESPOND_INPUT = l.object({
  repo: did,
  awardUri: createRecordUriSchema(app.certified.badge.award.$type),
  badgeUri: l.optional(createRecordUriSchema(app.certified.badge.definition.$type)),
  response: l.enum(["accepted", "rejected"]),
});
const CREATE_INPUT = l.object({
  repo: did,
  badge: l.object({
    title: text,
    badgeType: text,
    description: text,
    icon: l.nullable(newImage),
    allowedIssuers: l.nullable(l.array(text, { minLength: 1, maxLength: MAX_ALLOWED_ISSUERS })),
  }),
});
const AWARD_INPUT = l.object({
  repo: did,
  awards: l.object({
    definitionUri: createRecordUriSchema(app.certified.badge.definition.$type),
    subjects: l.array(text, { minLength: 1, maxLength: MAX_RECIPIENTS }),
    note: text,
    url: webAddress,
    validUntil: day,
  }),
});

const MESSAGES: Record<"respond" | "create" | "award", Record<ActionFailure, string>> = {
  respond: {
    "signed-out": "Your session has ended. Sign in again to respond to badges.",
    forbidden: "You can't respond to badges for this account.",
    invalid: "That badge response couldn't be saved.",
    unknown: "We couldn't confirm whether your response was saved. Reload to check.",
    unavailable: "Couldn't save your response right now. Please try again.",
  },
  create: {
    "signed-out": "Your session has ended. Sign in again to create a badge.",
    forbidden: "You can't create badges for this account.",
    invalid: "Check the badge details and try again.",
    unknown: "We couldn't confirm whether the badge was created. Reload to check.",
    unavailable: "Couldn't create the badge right now. Please try again.",
  },
  award: {
    "signed-out": "Your session has ended. Sign in again to award a badge.",
    forbidden: "This account isn't allowed to award this badge.",
    invalid: "Check the recipient and award details, then try again.",
    unknown: "We couldn't confirm whether the badge was awarded. Reload to check.",
    unavailable: "Couldn't award the badge right now. Please try again.",
  },
};

/** Accepts or rejects a received badge award for `repo`. */
export async function respondToBadge(
  repo: Did,
  input: {
    awardUri: AtUri;
    badgeUri?: AtUri;
    response: "accepted" | "rejected";
  },
): Promise<RespondBadgeResult> {
  const checked = parseInput(RESPOND_INPUT, { ...input, repo });
  if (!checked) return buildFailure("invalid", MESSAGES.respond);
  const { awardUri, badgeUri, response } = checked;

  try {
    const access = await authorizeWrite(checked.repo, "member");
    if (!access.ok) return buildFailure(access.reason, MESSAGES.respond);
    const { session } = access;

    const context = await getSdkContext(session);
    const writeOptions = getWriteOptions(session, checked.repo);
    await respondToBadgeAward(context, { award: { uri: awardUri }, response }, writeOptions);
    const expired = [
      tags.badges(checked.repo),
      tags.endorsements(checked.repo),
      tags.feed(checked.repo),
    ];
    if (badgeUri) {
      expired.push(tags.badge(badgeUri));
      const owner = getDidFromUri(badgeUri);
      if (owner !== checked.repo) expired.push(tags.badges(owner));
    }
    const indexed = await waitAndExpire(
      async () => (await getIndexedBadgeAwardResponse(awardUri)) === response,
      expired,
    );
    await trackServerEvent("Respond to badge", {
      props: { status: response, scope: access.asOrganization ? "organization" : "personal" },
    });
    return { ok: true, response, indexed };
  } catch (err) {
    return buildFailure(getWriteFailure(err, "respond to badge"), MESSAGES.respond);
  }
}

/** Creates a new `app.certified.badge.definition` in `repo`. */
export async function createBadge(repo: Did, badge: NewBadge): Promise<CreateBadgeResult> {
  const checked = parseInput(CREATE_INPUT, { repo, badge });
  if (!checked) return buildFailure("invalid", MESSAGES.create);
  const { title, badgeType, description, icon, allowedIssuers } = checked.badge;

  try {
    const access = await authorizeWrite(checked.repo, "member");
    if (!access.ok) return buildFailure(access.reason, MESSAGES.create);
    const { session } = access;

    const issuers = new Set<string>();
    for (const entry of allowedIssuers ?? []) {
      const issuer = await resolveAccountDid(entry);
      if (!issuer) {
        const message = `Couldn't find account "${entry}". Enter a username, profile link, or Permanent ID.`;
        return { ...buildInvalidFailure(message), fields: { issuers: message } };
      }
      issuers.add(issuer);
    }

    const context = await getSdkContext(session);
    const writeOptions = getWriteOptions(session, checked.repo);
    const newBadge: BadgeDefinitionInput = {
      title: title.trim(),
      badgeType: badgeType.trim(),
      description: description.trim() || undefined,
      icon: icon ?? undefined,
      allowedIssuers: allowedIssuers ? [...issuers] : undefined,
    };
    const created = await createBadgeDefinition(context, newBadge, writeOptions);
    const indexed = await waitAndExpire(
      () => isBadgeDefinitionIndexed(created.uri),
      [tags.badges(checked.repo), tags.feed(checked.repo)],
    );
    await trackServerEvent("Create badge", {
      props: { scope: access.asOrganization ? "organization" : "personal" },
    });
    const rkey = getRkeyFromUri(created.uri);
    return {
      ok: true,
      uri: created.uri,
      href: getBadgeHref({ ownerDid: repo, rkey }),
      indexed,
    };
  } catch (err) {
    return buildFailure(getWriteFailure(err, "create badge definition"), MESSAGES.create);
  }
}

const MAX_AWARDS_PER_MINUTE = 2 * MAX_RECIPIENTS;

type CreatedAward = { uri: AtUri; subject: { did: Did } | { uri: AtUri } };

/**
 * After awards were written (all of a batch, or the ones before an error):
 * waits for the last in the index, then expires every page they change.
 */
async function expireAwards(
  repo: Did,
  definitionUri: AtUri,
  created: CreatedAward[],
): Promise<boolean> {
  const lastUri = created.at(-1)?.uri;
  if (!lastUri) return true;
  const expired = [
    tags.badge(definitionUri),
    tags.badges(repo),
    tags.endorsements(repo),
    tags.feed(repo),
  ];
  const definitionOwner = getDidFromUri(definitionUri);
  if (definitionOwner && definitionOwner !== repo) expired.push(tags.badges(definitionOwner));
  for (const { subject } of created) {
    if ("did" in subject) {
      expired.push(
        tags.badges(subject.did),
        tags.endorsements(subject.did),
        tags.feed(subject.did),
      );
    } else {
      expired.push(tags.badges(subject.uri), tags.project(subject.uri));
      const owner = getDidFromUri(subject.uri);
      if (owner) expired.push(tags.badges(owner), tags.feed(owner));
    }
  }
  return waitAndExpire(() => isBadgeAwardIndexed(lastUri), expired);
}

/** The account or record each of `entries` names, or null; ten at a time. */
async function resolveRecipients(entries: string[]) {
  const recipients: Awaited<ReturnType<typeof resolveAwardSubject>>[] = [];
  for (let i = 0; i < entries.length; i += 10) {
    recipients.push(...(await Promise.all(entries.slice(i, i + 10).map(resolveAwardSubject))));
  }
  return recipients;
}

// upstream: sdk-batch-writes
/**
 * Awards a badge to one or many recipients, with the same note, link and last
 * day. Looks up every recipient before writing, so a typo leaves nothing written.
 */
export async function awardBadgeToSubjects(
  repo: Did,
  awards: NewAwards,
): Promise<BatchAwardBadgeResult> {
  const checked = parseInput(AWARD_INPUT, { repo, awards });
  if (!checked) return buildFailure("invalid", MESSAGES.award);
  const { definitionUri, subjects, note, url, validUntil } = checked.awards;

  const createdAwards: CreatedAward[] = [];
  try {
    const access = await authorizeWrite(checked.repo, "member");
    if (!access.ok) return buildFailure(access.reason, MESSAGES.award);
    const { session } = access;

    const recipients = await resolveRecipients(subjects);
    const unresolved = subjects.filter((_, i) => !recipients[i]);
    if (unresolved.length > 0) {
      const sample = unresolved.slice(0, 3).join(", ");
      const extra = unresolved.length > 3 ? ` and ${unresolved.length - 3} more` : "";
      return buildInvalidFailure(
        `Couldn't find ${getPluralForm(unresolved.length, "recipient", "recipients")}: ${sample}${extra}. Check the username, link, or Permanent ID.`,
      );
    }
    // Two entries can name the same one.
    const targets = new Map(
      recipients.flatMap((subject) =>
        subject ? [["did" in subject ? subject.did : subject.uri, subject]] : [],
      ),
    );

    const awardsKey = `write:badge-award:${session.did}`;
    if (!(await consumeRateLimit(awardsKey, MAX_AWARDS_PER_MINUTE, { count: targets.size }))) {
      return buildTooFastFailure();
    }

    const context = await getSdkContext(session);
    const writeOptions = getWriteOptions(session, checked.repo);
    for (const subject of targets.values()) {
      const newAward: AwardBadgeInput = {
        definition: { uri: definitionUri },
        subject,
        note: note.trim() || undefined,
        url: normalizeUrl(url) ?? undefined,
        validUntil: validUntil ? `${validUntil}T23:59:59Z` : undefined,
      };
      const created = await awardBadge(context, newAward, writeOptions);
      createdAwards.push({ uri: created.uri, subject });
    }

    const indexed = await expireAwards(checked.repo, definitionUri, createdAwards);
    await trackServerEvent("Award badge", {
      props: {
        count: createdAwards.length,
        scope: access.asOrganization ? "organization" : "personal",
      },
    });
    return {
      ok: true,
      count: createdAwards.length,
      uris: createdAwards.map((a) => a.uri),
      indexed,
    };
  } catch (err) {
    if (createdAwards.length > 0) {
      // Some were written: pages must show them, or a retry duplicates them.
      await expireAwards(checked.repo, definitionUri, createdAwards);
      return buildFailure("unknown", {
        ...MESSAGES.award,
        unknown: `Awarded ${createdAwards.length} before an error interrupted the batch. Reload to check which recipients received the badge before trying again.`,
      });
    }
    return buildFailure(getWriteFailure(err, "award badge"), MESSAGES.award);
  }
}
